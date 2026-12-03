import { isIdentityDocumentKind, type RawDocumentReading } from "../../domain/entities/identity-document.js";
import type { IdentityReadFailureReason } from "../../domain/errors.js";

/** Partilhado pelos leitores (OpenAI, Gemini): instrução, leitura da resposta, motivo e registo das falhas. */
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

/** Erro da API → motivo para a pessoa. */
export function reasonOf(e: unknown): IdentityReadFailureReason {
  const status = (e as { status?: number } | null)?.status;
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 400) return "unreadable";
  return "service";
}

/** Só o tipo de falha, estado e código da API — nunca o conteúdo nem a resposta (dados pessoais). */
export function logFailure(provider: string, stage: string, e: unknown): void {
  const err = (e ?? {}) as { status?: number; code?: string; type?: string; name?: string };
  console.error(JSON.stringify({ event: "identity_documents.read_failed", provider, stage, status: err.status ?? null, code: err.code ?? err.type ?? err.name ?? null }));
}
