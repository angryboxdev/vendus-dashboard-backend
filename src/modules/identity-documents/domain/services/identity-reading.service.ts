import {
  isIdentityDocumentKind,
  type FieldConflict,
  type FieldSource,
  type IdentityDocumentKind,
  type IdentityFields,
  type IdentityImportResult,
  type RawDocumentReading,
  type ReadDocument,
  type SuggestedField,
} from "../entities/identity-document.js";
import { toAlpha2 } from "./country-codes.js";
import { parseMrz } from "./mrz.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PARTICLES = new Set(["da", "das", "de", "del", "der", "di", "do", "dos", "du", "e", "la", "le", "van", "von", "y"]);

/**
 * «JOÃO DA SILVA» → «João da Silva». Partículas sempre em minúsculas (também
 * no início do apelido: «da Silva», para o nome completo ficar «João da Silva»),
 * exceto se forem a única palavra.
 */
export function titleCaseName(raw: string | null | undefined): string | null {
  const s = (raw ?? "").replace(/</g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const words = s.toLocaleLowerCase("pt-PT").split(" ");
  return words
    .map((w) =>
      words.length > 1 && PARTICLES.has(w)
        ? w
        : w
            .split(/([-'’])/)
            .map((p) => (p.length > 0 && !/[-'’]/.test(p) ? p[0]!.toLocaleUpperCase("pt-PT") + p.slice(1) : p))
            .join(""),
    )
    .join(" ");
}

/** Para comparar nomes entre a zona visual e a MRZ (sem acentos nem pontuação). */
export function foldName(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .trim();
}

/** A MRZ corta nomes longos: confere se um é prefixo do outro, palavra a palavra. */
function namesAgree(visual: string, mrz: string): boolean {
  const a = foldName(visual);
  const b = foldName(mrz);
  if (!a || !b) return true;
  return a === b || a.startsWith(b) || b.startsWith(a) || a.replace(/ /g, "").startsWith(b.replace(/ /g, ""));
}

export function normalizeDocumentNumber(raw: string | null | undefined): string | null {
  const s = (raw ?? "").toUpperCase().replace(/[\s.\-<]/g, "");
  return /^[A-Z0-9]{4,20}$/.test(s) ? s : null;
}

function validDate(raw: string | null | undefined): string | null {
  if (!raw || !DATE.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : raw;
}

/** NIF português: 9 dígitos com dígito de controlo (módulo 11). */
export function isValidPtNif(nif: string): boolean {
  if (!/^\d{9}$/.test(nif)) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(nif[i]) * (9 - i);
  const check = 11 - (sum % 11);
  return (check >= 10 ? 0 : check) === Number(nif[8]);
}

/**
 * Tipo pelo código da MRZ, quando a IA não o reconheceu (ex.: só o verso numa
 * foto): passaporte «P…»; cartões portugueses — Título de Residência «IR»,
 * Cartão de Cidadão «I»/«ID».
 */
export function kindFromMrz(mrz: { documentCode: string; issuingState: string | null; format: "TD1" | "TD3" }): IdentityDocumentKind | null {
  if (mrz.documentCode.startsWith("P")) return "passaporte";
  if (mrz.format !== "TD1" || mrz.issuingState !== "PT") return null;
  if (mrz.documentCode === "IR") return "titulo_residencia";
  if (mrz.documentCode === "I" || mrz.documentCode === "ID") return "cartao_cidadao";
  return null;
}

/** NISS português: 11 dígitos; o último é 9 − (Σ dígito × peso mod 10), pesos 29,23,19,17,13,11,7,5,3,2. */
export function isValidPtNiss(niss: string): boolean {
  if (!/^\d{11}$/.test(niss)) return false;
  const weights = [29, 23, 19, 17, 13, 11, 7, 5, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(niss[i]), 0);
  return 9 - (sum % 10) === Number(niss[10]);
}

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Valida e normaliza o que o leitor devolveu de um documento. Uma MRZ cujos
 * dígitos de controlo conferem prevalece sobre a zona visual nos números e
 * datas (a leitura da IA pode trocar um dígito; a MRZ verificada não). Os
 * nomes ficam os da zona visual (têm acentos), com aviso se não conferirem.
 */
export function normalizeReading(raw: RawDocumentReading, file: { index: number; name: string }, today: string): ReadDocument {
  const warnings: string[] = [];
  const mrz = parseMrz(raw.mrz, today);
  let kind: IdentityDocumentKind | null = isIdentityDocumentKind(raw.kind) ? raw.kind : null;
  if (!kind && mrz?.valid) kind = kindFromMrz(mrz);

  const fields: IdentityFields = {
    firstName: titleCaseName(raw.givenNames),
    lastName: titleCaseName(raw.surname),
    documentNumber: normalizeDocumentNumber(raw.documentNumber),
    birthDate: validDate(raw.birthDate),
    sex: raw.sex === "M" || raw.sex === "F" ? raw.sex : null,
    nationality: toAlpha2(raw.nationality),
    expiryDate: validDate(raw.expiryDate),
    nif: null,
    niss: null,
  };

  const nif = (raw.nif ?? "").replace(/\D/g, "");
  if (nif) {
    if (isValidPtNif(nif)) fields.nif = nif;
    else warnings.push("O NIF lido não é válido — confirme-o à mão.");
  }
  const niss = (raw.niss ?? "").replace(/\D/g, "");
  if (niss) {
    if (isValidPtNiss(niss)) fields.niss = niss;
    else warnings.push("O número de Segurança Social lido não é válido — confirme-o à mão.");
  }

  if (mrz && !mrz.valid) warnings.push("A zona de leitura ótica (linhas com «<») não confere — confirme os dados com o documento.");
  if (mrz?.valid) {
    const fix = <K extends "documentNumber" | "birthDate" | "expiryDate" | "sex" | "nationality">(key: K, value: IdentityFields[K] | null, label: string) => {
      if (value === null) return;
      if (fields[key] !== null && fields[key] !== value) warnings.push(`${label} corrigido pela zona de leitura ótica.`);
      fields[key] = value;
    };
    fix("documentNumber", normalizeDocumentNumber(mrz.documentNumber), "Número do documento");
    fix("birthDate", mrz.birthDate, "Data de nascimento");
    fix("expiryDate", mrz.expiryDate, "Validade");
    fix("sex", mrz.sex, "Sexo");
    fix("nationality", mrz.nationality, "Nacionalidade");
    if (!fields.lastName) fields.lastName = titleCaseName(mrz.surname);
    if (!fields.firstName) fields.firstName = titleCaseName(mrz.givenNames);
    if (!namesAgree(`${fields.firstName ?? ""} ${fields.lastName ?? ""}`, `${mrz.givenNames} ${mrz.surname}`) &&
        !namesAgree(`${fields.lastName ?? ""} ${fields.firstName ?? ""}`, `${mrz.surname} ${mrz.givenNames}`)) {
      warnings.push("O nome lido não confere com a zona de leitura ótica — confirme-o.");
    }
  }

  if (fields.birthDate && fields.birthDate >= today) {
    warnings.push("A data de nascimento lida não é válida — confirme-a.");
    fields.birthDate = null;
  }
  if (fields.expiryDate && fields.expiryDate < today) warnings.push(`Documento caducado desde ${ddmmyyyy(fields.expiryDate)}.`);
  if (!kind) warnings.push("Não parece um Cartão de Cidadão, Título de Residência ou Passaporte.");

  const namesFromPrint = !!(titleCaseName(raw.givenNames) || titleCaseName(raw.surname));
  return { fileIndex: file.index, fileName: file.name, kind, fields, mrzVerified: mrz?.valid === true, namesFromPrint, warnings };
}

/** Qual documento manda em cada campo quando há mais de um. */
const PERSONAL_ORDER: (IdentityDocumentKind | null)[] = ["cartao_cidadao", "passaporte", "titulo_residencia", null];
/** O número de identificação da ficha: o CC para portugueses; o TR antes do passaporte para estrangeiros. */
const ID_NUMBER_ORDER: (IdentityDocumentKind | null)[] = ["cartao_cidadao", "titulo_residencia", "passaporte"];

const value = (d: ReadDocument, f: SuggestedField): string | null => {
  const x = d.fields;
  switch (f) {
    case "gender":
      return x.sex;
    case "idCardNumber":
      return x.documentNumber;
    default:
      return x[f];
  }
};
/** Quantas letras acentuadas — entre grafias iguais, a com acentos é a impressa. */
const accents = (s: string) => (s.normalize("NFD").match(/[̀-ͯ]/g) ?? []).length;
const sameValue = (f: SuggestedField, a: string, b: string) =>
  f === "firstName" || f === "lastName" ? foldName(a) === foldName(b) : a === b;

/**
 * Junta os documentos lidos numa sugestão para a ficha. Cada campo vem do
 * documento mais fiável (MRZ verificada primeiro, depois CC > Passaporte > TR;
 * o número de identificação segue CC > TR > Passaporte);
 * valores diferentes entre documentos ficam em `conflicts` para a pessoa
 * escolher. O número de identificação não é conflito (cada documento tem o seu).
 */
export function mergeReadings(documents: ReadDocument[]): IdentityImportResult {
  const suggested: IdentityImportResult["suggested"] = {};
  const sources: IdentityImportResult["sources"] = {};
  const conflicts: FieldConflict[] = [];
  const rank = (order: (IdentityDocumentKind | null)[]) => (d: ReadDocument) => {
    const i = order.indexOf(d.kind);
    return i < 0 ? order.length : i;
  };

  const fields: SuggestedField[] = ["firstName", "lastName", "birthDate", "gender", "nationality", "idCardNumber", "nif", "niss"];
  for (const f of fields) {
    const order = f === "idCardNumber" ? ID_NUMBER_ORDER : PERSONAL_ORDER;
    const byRank = rank(order);
    const candidates = documents
      .filter((d) => value(d, f) !== null && (f !== "idCardNumber" || order.includes(d.kind)))
      .sort((a, b) =>
        // Nomes: primeiro os impressos (têm acentos); a MRZ não os tem e corta-os.
        ((f === "firstName" || f === "lastName") && (Number(b.namesFromPrint) - Number(a.namesFromPrint) || accents(value(b, f)!) - accents(value(a, f)!))) ||
        (f === "idCardNumber"
          ? byRank(a) - byRank(b) || Number(b.mrzVerified) - Number(a.mrzVerified) || a.fileIndex - b.fileIndex
          : Number(b.mrzVerified) - Number(a.mrzVerified) || byRank(a) - byRank(b) || a.fileIndex - b.fileIndex),
      );
    const best = candidates[0];
    if (!best) continue;
    const chosen = value(best, f)!;
    suggested[f] = chosen;
    sources[f] = { value: chosen, fileIndex: best.fileIndex, kind: best.kind };
    if (f === "idCardNumber") continue;
    const options: FieldSource[] = [];
    for (const d of candidates) {
      const v = value(d, f)!;
      if (!options.some((o) => sameValue(f, o.value, v))) options.push({ value: v, fileIndex: d.fileIndex, kind: d.kind });
    }
    if (options.length > 1) conflicts.push({ field: f, chosen, options });
  }
  return { documents, suggested, sources, conflicts };
}
