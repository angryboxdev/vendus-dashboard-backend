import * as sharpNs from "sharp";
// sharp é CommonJS: em ESM (produção) chega como `default`; nos testes (CommonJS) é a própria função.
type SharpFn = typeof import("sharp");
const sharp: SharpFn = typeof sharpNs === "function" ? (sharpNs as unknown as SharpFn) : (sharpNs as unknown as { default: SharpFn }).default;
import type { AiExtractionPort } from "../../domain/ports/out/ai-extraction.port.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import { AiReadingFailedError } from "../../domain/errors.js";
import { EXTRACTION_PROMPT, parseExtractionJson, type RawExtractionJson } from "./ai-extraction.shared.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 45_000;
/**
 * O Gemini aceita o ficheiro inline até ~20 MB por pedido (já em base64, +33%). Acima de 14 MB:
 * fotografias reduzidas a 4096 px (JPEG 90), PDF enviado como imagens das páginas.
 */
export const INLINE_MAX_BYTES = 14 * 1024 * 1024;
const LARGE_IMAGE_MAX_SIDE = 4096;

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}
interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/**
 * Leitura das faturas com o Google Gemini (`generateContent` por HTTP, sem SDK — o mesmo fornecedor e
 * chave do assistente e do RH). Mesmo pedido e mesmo resultado do `OpenAiExtractionAdapter`
 * (`ai-extraction.shared.ts`). O Gemini lê PDF diretamente: o PDF vai tal como está (todas as páginas),
 * sem conversão. A chave vai só no cabeçalho `x-goog-api-key`; nada é guardado nem registado.
 */
export class GeminiExtractionAdapter implements AiExtractionPort {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    /** Páginas do PDF em PNG (processo filho em produção) — só para PDF acima do limite inline. */
    private readonly renderPdf?: (buffer: Buffer) => Promise<Buffer[]>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async extract(fileBuffer: Buffer, mimeType: string): Promise<AiExtractionResult> {
    const isImage = mimeType.startsWith("image/");
    const isPdf = mimeType === "application/pdf";
    if (!isImage && !isPdf) throw new Error(`Unsupported mimeType for extraction: ${mimeType}`);

    let raw: RawExtractionJson;
    try {
      const parts = await this.fileParts(fileBuffer, mimeType, isPdf);
      raw = await this.call([{ text: EXTRACTION_PROMPT }, ...parts]);
    } catch (err) {
      throw classifyGeminiFailure(err);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiReadingFailedError("unreadable_response");
    return parseExtractionJson(raw);
  }

  private async fileParts(buffer: Buffer, mimeType: string, isPdf: boolean): Promise<GeminiPart[]> {
    if (buffer.length <= INLINE_MAX_BYTES) return [inline(mimeType, buffer)];
    if (isPdf) {
      if (!this.renderPdf) throw new Error("pdf_conversion_failed");
      const pages = await this.renderPdf(buffer);
      if (pages.length === 0) throw new Error("pdf_conversion_failed");
      return pages.map((p) => inline("image/png", p));
    }
    const reduced = await sharp(buffer)
      .rotate()
      .resize({ width: LARGE_IMAGE_MAX_SIDE, height: LARGE_IMAGE_MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();
    return [inline("image/jpeg", reduced)];
  }

  private async call(parts: GeminiPart[]): Promise<RawExtractionJson> {
    const res = await this.fetchFn(`${BASE}/${encodeURIComponent(this.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new GeminiHttpError(res.status, await res.text().catch(() => ""));
    const body = (await res.json()) as GeminiResponse;
    const candidate = body.candidates?.[0];
    const blocked = body.promptFeedback?.blockReason ?? (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "PROHIBITED_CONTENT" ? candidate.finishReason : null);
    if (blocked) throw new AiReadingFailedError("unavailable", `o serviço de IA recusou o documento (${blocked})`);
    const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return JSON.parse(text.replace(/```json\n?|\n?```/g, "").trim()) as RawExtractionJson;
  }
}

function inline(mimeType: string, buffer: Buffer): GeminiPart {
  return { inlineData: { mimeType, data: buffer.toString("base64") } };
}

/** Resposta HTTP de erro do Gemini (só o estado e o motivo; a chave nunca aparece). */
export class GeminiHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status}`);
    this.name = "GeminiHttpError";
  }
}

/** Motivo exato da falha, com as mesmas razões da OpenAI (a mensagem chega ao ecrã e à fila). */
export function classifyGeminiFailure(err: unknown): AiReadingFailedError {
  if (err instanceof AiReadingFailedError) return err;
  if (err instanceof GeminiHttpError) {
    // Chave inválida: o Gemini responde 400 com API_KEY_INVALID (401/403 sem permissão).
    if (err.status === 401 || err.status === 403 || /API_KEY_INVALID|API key not valid/i.test(err.body)) return new AiReadingFailedError("auth");
    // 429 RESOURCE_EXHAUSTED: limite por minuto ou quota — tenta-se mais tarde.
    if (err.status === 429) return new AiReadingFailedError("rate_limit");
    return new AiReadingFailedError("unavailable", `HTTP ${err.status}`);
  }
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return new AiReadingFailedError("timeout");
  if (err instanceof SyntaxError) return new AiReadingFailedError("unreadable_response");
  if (err instanceof Error && err.message === "pdf_conversion_failed") return new AiReadingFailedError("unavailable", "não foi possível converter o PDF em imagem");
  if (err instanceof TypeError) return new AiReadingFailedError("unavailable", "sem ligação ao serviço de IA");
  return new AiReadingFailedError("unavailable", err instanceof Error ? err.message : String(err));
}
