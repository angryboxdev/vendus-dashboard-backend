import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";
import { IDENTITY_PROMPT, logFailure, parseReaderJson, reasonOf } from "./identity-reader.shared.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 60_000;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/**
 * Leitor de documentos de identificação com o Google Gemini (`generateContent`,
 * HTTP sem SDK — o mesmo fornecedor e chave do assistente do RH). PDF e fotos
 * vão inline tal como estão (o Gemini lê PDF diretamente). A chave vai só no
 * cabeçalho `x-goog-api-key`; nada é guardado nem registado.
 */
export class GeminiIdentityReaderAdapter implements IdentityDocumentReaderPort {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  get available(): boolean {
    return !!this.apiKey;
  }

  async read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    if (!this.apiKey) throw new IdentityReadFailedError("auth");
    let res: Response;
    try {
      res = await this.fetchFn(`${BASE}/${encodeURIComponent(this.model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: IDENTITY_PROMPT }, { inlineData: { mimeType: file.mimeType, data: file.buffer.toString("base64") } }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      logFailure("gemini", "request", e);
      throw new IdentityReadFailedError("service");
    }
    if (!res.ok) {
      logFailure("gemini", "request", { status: res.status });
      throw new IdentityReadFailedError(reasonOf({ status: res.status }));
    }
    const body = (await res.json()) as GeminiResponse;
    const candidate = body.candidates?.[0];
    if (body.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY" || candidate?.finishReason === "PROHIBITED_CONTENT") {
      logFailure("gemini", "refusal", { code: body.promptFeedback?.blockReason ?? candidate?.finishReason });
      throw new IdentityReadFailedError("refused");
    }
    const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    try {
      return parseReaderJson(text || "{}");
    } catch (e) {
      logFailure("gemini", "parse", e);
      throw new IdentityReadFailedError("unreadable");
    }
  }
}
