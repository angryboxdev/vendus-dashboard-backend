import OpenAI from "openai";
import { pdf as pdfToImg } from "pdf-to-img";
import { isIdentityDocumentKind, type RawDocumentReading } from "../../domain/entities/identity-document.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

/** Frente e verso cabem em 2 páginas; mais do que isto é quase sempre lixo e custa leitura. */
const MAX_PDF_PAGES = 4;

export const IDENTITY_PROMPT = `You read identity documents for an HR system in Portugal. The images are pages of ONE uploaded file.
Find every identity document in them. Accepted kinds:
- "cartao_cidadao": Portuguese Citizen Card (Cartão de Cidadão), front and/or back
- "titulo_residencia": Portuguese residence permit (Título de Residência / Autorização de Residência card)
- "passaporte": passport (any country), data page
Front and back of the SAME card are ONE document. Anything else (or unreadable): use kind null.

Return ONLY JSON: {"documents":[{...}]} where each document has:
- kind: "cartao_cidadao" | "titulo_residencia" | "passaporte" | null
- surname: surname(s) exactly as printed in the visual zone, keeping accents (e.g. "DA SILVA SANTOS"), or null
- givenNames: given name(s) exactly as printed, keeping accents, or null
- documentNumber: the document number as printed (Cartão de Cidadão: "N.º Documento / Document No." e.g. "12345678 9 ZZ1"), or null
- birthDate: "YYYY-MM-DD" or null
- sex: "M" | "F" | null
- nationality: ISO 3166-1 alpha-3 country code of the holder's nationality (e.g. "PRT", "BRA", "NPL"), or null
- expiryDate: "YYYY-MM-DD" (date of expiry / validade), or null
- nif: Portuguese tax number (NIF / "N.º Identificação Fiscal") ONLY if printed on this document, digits only, or null
- niss: Portuguese social security number (NISS / "N.º Segurança Social") ONLY if printed, digits only, or null
- mrz: array with the machine readable zone lines (the lines made of capital letters, digits and "<") transcribed character by character, without spaces, or null if not visible
Never guess: use null for anything not clearly printed. Dates printed as DD MM YYYY must be converted to YYYY-MM-DD.`;

interface RawJson {
  documents?: Array<Record<string, unknown>>;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** JSON do modelo → leituras em bruto (tolerante a campos em falta ou de tipo errado). */
export function parseReaderJson(text: string): RawDocumentReading[] {
  const json = JSON.parse(text.replace(/```json\n?|\n?```/g, "").trim()) as RawJson;
  return (json.documents ?? []).map((d) => ({
    kind: isIdentityDocumentKind(d.kind) ? d.kind : null,
    surname: str(d.surname),
    givenNames: str(d.givenNames),
    documentNumber: str(d.documentNumber),
    birthDate: str(d.birthDate),
    sex: str(d.sex)?.toUpperCase() ?? null,
    nationality: str(d.nationality),
    expiryDate: str(d.expiryDate),
    nif: str(d.nif),
    niss: str(d.niss),
    mrz: Array.isArray(d.mrz) ? d.mrz.filter((l): l is string => typeof l === "string") : null,
  }));
}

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
    if (!this.openai) throw new Error("identity_reader_unavailable");
    const images: string[] = [];
    if (file.mimeType === "application/pdf") {
      for await (const page of await pdfToImg(file.buffer, { scale: 2 })) {
        images.push(`data:image/png;base64,${(page as Buffer).toString("base64")}`);
        if (images.length >= MAX_PDF_PAGES) break;
      }
      if (images.length === 0) throw new Error("pdf_conversion_failed");
    } else {
      images.push(`data:${file.mimeType};base64,${file.buffer.toString("base64")}`);
    }

    const response = await this.openai.chat.completions.create({
      model: this.model,
      temperature: 0,
      max_tokens: 1500,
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
    return parseReaderJson(response.choices[0]?.message?.content ?? "{}");
  }
}
