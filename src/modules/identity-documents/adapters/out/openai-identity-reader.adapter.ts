import OpenAI from "openai";
import { pdf as pdfToImg } from "pdf-to-img";
import { isIdentityDocumentKind, type RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError, type IdentityReadFailureReason } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

/** Frente e verso cabem em 2 páginas; mais do que isto é quase sempre lixo e custa leitura. */
const MAX_PDF_PAGES = 4;

export const IDENTITY_PROMPT = `You read identity documents for an HR system in Portugal, to fill in an employee record the employer is legally required to keep. The images are pages of ONE uploaded file (a scan, a PDF or a phone photo — the card may be held in a hand, rotated or on top of other papers; read only the card).
Find every identity document in them. Accepted kinds:
- "cartao_cidadao": Portuguese Citizen Card (Cartão de Cidadão), front and/or back
- "titulo_residencia": Portuguese residence permit (Título de Residência / Autorização de Residência card)
- "passaporte": passport (any country), data page
Front and back of the SAME card are ONE document. A file may contain only the front or only the back:
- the BACK of a residence permit has the machine readable zone starting with "IR" + "PRT" (e.g. "IRPRT…"), plus the NIF, NISS, address and issue data → kind "titulo_residencia"
- the BACK of a Citizen Card has the machine readable zone starting with "I<PRT" → kind "cartao_cidadao"
Anything else (or unreadable): use kind null.

Return ONLY JSON: {"documents":[{...}]} where each document has:
- kind: "cartao_cidadao" | "titulo_residencia" | "passaporte" | null
- surname: surname(s) exactly as printed in the visual zone (the "Apelidos/Surnames" field), keeping accents (e.g. "DA SILVA SANTOS"); NEVER copy it from the machine readable zone — null if the printed field is not in the image (e.g. only the back)
- givenNames: given name(s) exactly as printed in the visual zone, keeping accents (e.g. "Cícero"); same rule as surname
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
    if (!this.openai) throw new IdentityReadFailedError("auth");
    const images: string[] = [];
    if (file.mimeType === "application/pdf") {
      try {
        for await (const page of await pdfToImg(file.buffer, { scale: 2 })) {
          images.push(`data:image/png;base64,${(page as Buffer).toString("base64")}`);
          if (images.length >= MAX_PDF_PAGES) break;
        }
      } catch (e) {
        logFailure("pdf_conversion", e);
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
      logFailure("openai", e);
      throw new IdentityReadFailedError(reasonOf(e));
    }
    if (message?.refusal) {
      logFailure("refusal", null);
      throw new IdentityReadFailedError("refused");
    }
    try {
      return parseReaderJson(message?.content ?? "{}");
    } catch (e) {
      logFailure("parse", e);
      throw new IdentityReadFailedError("unreadable");
    }
  }
}

/** Erro da API → motivo para a pessoa. */
export function reasonOf(e: unknown): IdentityReadFailureReason {
  const status = (e as { status?: number } | null)?.status;
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 400) return "unreadable";
  return "service";
}

/** Só o tipo de falha, estado e código da API — nunca o conteúdo nem a resposta (dados pessoais). */
function logFailure(stage: string, e: unknown): void {
  const err = (e ?? {}) as { status?: number; code?: string; type?: string; name?: string };
  console.error(JSON.stringify({ event: "identity_documents.read_failed", stage, status: err.status ?? null, code: err.code ?? err.type ?? err.name ?? null }));
}
