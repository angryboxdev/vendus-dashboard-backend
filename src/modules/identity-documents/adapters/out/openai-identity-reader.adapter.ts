import OpenAI from "openai";
import { pdf as pdfToImg } from "pdf-to-img";
import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import { IDENTITY_PROMPT, logFailure, parseReaderJson, reasonOf } from "./identity-reader.shared.js";

import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

export { IDENTITY_PROMPT, parseReaderJson, reasonOf };

/** Frente e verso cabem em 2 páginas; mais do que isto é quase sempre lixo e custa leitura. */
const MAX_PDF_PAGES = 4;

/**
 * Leitor de documentos de identificação com a API de visão da OpenAI (o mesmo
 * fornecedor e chave da leitura de faturas). PDFs são convertidos em PNG por
 * página (como nas faturas); nada é guardado em disco.
 */
export class OpenAiIdentityReaderAdapter implements IdentityDocumentReaderPort {
  private readonly openai: OpenAI | null;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.openai = apiKey ? new OpenAI({ apiKey }) : null;
  }

  get available(): boolean {
    return this.openai !== null;
  }

  async read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    if (!this.openai) throw new IdentityReadFailedError("auth");
    const images: string[] = [];
    if (file.mimeType === "application/pdf") {
      try {
        for await (const page of await pdfToImg(file.buffer, { scale: 2 })) {
          images.push(`data:image/png;base64,${(page as Buffer).toString("base64")}`);
          if (images.length >= MAX_PDF_PAGES) break;
        }
      } catch (e) {
        logFailure("openai", "pdf_conversion", e);
        throw new IdentityReadFailedError("unreadable");
      }
      if (images.length === 0) throw new IdentityReadFailedError("unreadable");
    } else {
      images.push(`data:${file.mimeType};base64,${file.buffer.toString("base64")}`);
    }

    let message: { content?: string | null; refusal?: string | null } | undefined;
    try {
      // `max_completion_tokens` e sem `temperature`: aceites por todos os modelos de visão
      // (os mais recentes recusam `max_tokens` e `temperature` ≠ 1 com 400).
      const response = await this.openai.chat.completions.create({
        model: this.model,
        max_completion_tokens: 2000,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: IDENTITY_PROMPT },
              ...images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "high" as const } })),
            ],
          },
        ],
      });
      message = response.choices[0]?.message;
    } catch (e) {
      logFailure("openai", "request", e);
      throw new IdentityReadFailedError(reasonOf(e));
    }
    if (message?.refusal) {
      logFailure("openai", "refusal", null);
      throw new IdentityReadFailedError("refused");
    }
    try {
      return parseReaderJson(message?.content ?? "{}");
    } catch (e) {
      logFailure("openai", "parse", e);
      throw new IdentityReadFailedError("unreadable");
    }
  }
}
