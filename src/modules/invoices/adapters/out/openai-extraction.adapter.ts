import OpenAI from "openai";
import { pdf as pdfToImg } from "pdf-to-img";
import type { AiExtractionPort } from "../../domain/ports/out/ai-extraction.port.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import { EXTRACTION_PROMPT, parseExtractionJson, type RawExtractionJson } from "./ai-extraction.shared.js";
import { AiReadingFailedError } from "../../domain/errors.js";

export class OpenAiExtractionAdapter implements AiExtractionPort {
  private readonly openai: OpenAI;

  /**
   * `renderPdf`: páginas do PDF em PNG. Em produção vem do processo filho (`IsolatedPdfContentReaderAdapter`),
   * para a conversão não esgotar a memória do servidor; sem ele, converte aqui (testes/scripts).
   * A chamada à IA tem limite de tempo (sem ele, uma resposta que não chega prendia a leitura para sempre).
   */
  constructor(
    apiKey: string,
    private readonly renderPdf?: (buffer: Buffer) => Promise<Buffer[]>,
  ) {
    this.openai = new OpenAI({ apiKey, timeout: 45_000, maxRetries: 1 });
  }

  async extract(fileBuffer: Buffer, mimeType: string): Promise<AiExtractionResult> {
    const isImage = mimeType.startsWith("image/");
    const isPdf = mimeType === "application/pdf";

    if (!isImage && !isPdf) {
      throw new Error(`Unsupported mimeType for extraction: ${mimeType}`);
    }

    let raw: RawExtractionJson;

    try {
      if (isPdf) {
        // PDFs are not supported as image_url by the Vision API — convert each page to PNG first
        raw = await this.extractFromPdf(fileBuffer);
      } else {
        const base64 = fileBuffer.toString("base64");
        const dataUrl = `data:${mimeType};base64,${base64}`;
        raw = await this.extractFromImage(dataUrl);
      }
    } catch (err) {
      throw classifyAiFailure(err);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiReadingFailedError("unreadable_response");

    return parseExtractionJson(raw);
  }

  private async extractFromPdf(buffer: Buffer): Promise<RawExtractionJson> {
    const pageImages: OpenAI.Chat.ChatCompletionContentPart[] = [];
    const pages = this.renderPdf ? await this.renderPdf(buffer) : await renderInProcess(buffer);
    for (const pageBuffer of pages) {
      pageImages.push({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${pageBuffer.toString("base64")}`, detail: "high" },
      });
    }
    if (pageImages.length === 0) {
      throw new Error("pdf_conversion_failed");
    }
    return this.callVisionApi([{ type: "text", text: EXTRACTION_PROMPT }, ...pageImages]);
  }

  private async extractFromImage(imageUrl: string): Promise<RawExtractionJson> {
    return this.callVisionApi([
      { type: "text", text: EXTRACTION_PROMPT },
      { type: "image_url", image_url: { url: imageUrl, detail: "high" } },
    ]);
  }

  private async callVisionApi(content: OpenAI.Chat.ChatCompletionContentPart[]): Promise<RawExtractionJson> {
    const response = await this.openai.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 2000,
      messages: [{ role: "user", content }],
    });

    const text = response.choices[0]?.message?.content ?? "";
    const jsonText = text.replace(/```json\n?|\n?```/g, "").trim();
    return JSON.parse(jsonText) as RawExtractionJson;
  }
}

/**
 * Motivo exato da falha da IA (2026-12-13): a mensagem chega ao ecrã e à fila — antes a falha era
 * engolida e gravava-se um rascunho vazio sem aviso.
 */
export function classifyAiFailure(err: unknown): AiReadingFailedError {
  if (err instanceof AiReadingFailedError) return err;
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) return new AiReadingFailedError("auth");
  if (err instanceof OpenAI.RateLimitError) return new AiReadingFailedError(err.code === "insufficient_quota" ? "quota" : "rate_limit");
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new AiReadingFailedError("timeout");
  if (err instanceof SyntaxError) return new AiReadingFailedError("unreadable_response");
  if (err instanceof Error && err.message === "pdf_conversion_failed") return new AiReadingFailedError("unavailable", "não foi possível converter o PDF em imagem");
  if (err instanceof OpenAI.APIError && err.status) return new AiReadingFailedError("unavailable", `HTTP ${err.status}`);
  if (err instanceof OpenAI.APIConnectionError) return new AiReadingFailedError("unavailable", "sem ligação ao serviço de IA");
  return new AiReadingFailedError("unavailable", err instanceof Error ? err.message : String(err));
}

/** Conversão no próprio processo (só sem `renderPdf`: testes e scripts). */
async function renderInProcess(buffer: Buffer): Promise<Buffer[]> {
  const pages: Buffer[] = [];
  for await (const page of await pdfToImg(buffer, { scale: 2 })) pages.push(page as Buffer);
  return pages;
}
