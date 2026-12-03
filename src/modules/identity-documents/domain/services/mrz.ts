import type { DocumentSex } from "../entities/identity-document.js";
import { toAlpha2 } from "./country-codes.js";

/**
 * Zona de leitura ótica (MRZ) dos documentos de viagem — ICAO Doc 9303.
 * TD3 = passaporte (2 linhas × 44); TD1 = cartões (CC, Título de Residência:
 * 3 linhas × 30). Os dígitos de controlo dizem se a leitura está certa; só uma
 * MRZ que confere é usada para corrigir o que foi lido na zona visual.
 */
export interface MrzData {
  format: "TD1" | "TD3";
  documentCode: string;
  /** Estado emissor (alfa-2), ex.: PT no CC e no Título de Residência. */
  issuingState: string | null;
  documentNumber: string;
  surname: string;
  givenNames: string;
  birthDate: string | null;
  sex: DocumentSex | null;
  nationality: string | null;
  expiryDate: string | null;
  /** Todos os dígitos de controlo conferem (número, nascimento, validade e o composto). */
  valid: boolean;
}

const WEIGHTS = [7, 3, 1];

function charValue(ch: string): number {
  if (ch === "<") return 0;
  if (ch >= "0" && ch <= "9") return ch.charCodeAt(0) - 48;
  if (ch >= "A" && ch <= "Z") return ch.charCodeAt(0) - 55;
  return -1;
}

/** Dígito de controlo ICAO (pesos 7-3-1, módulo 10). Null se houver carácter inválido. */
export function checkDigit(field: string): number | null {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    const v = charValue(field[i]!);
    if (v < 0) return null;
    sum += v * WEIGHTS[i % 3]!;
  }
  return sum % 10;
}

const checks = (field: string, digit: string | undefined): boolean => {
  const d = checkDigit(field);
  return d !== null && digit !== undefined && String(d) === (digit === "<" ? "0" : digit);
};

/** Limpa uma linha transcrita: maiúsculas, sem espaços, `«`/`‹` → `<`. */
function cleanLine(l: string): string {
  return l
    .toUpperCase()
    .replace(/[«‹＜]/g, "<")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "");
}

/** YYMMDD → YYYY-MM-DD. Nascimento: século que não fique no futuro; validade: sempre 20YY. */
export function mrzDate(yymmdd: string, kind: "birth" | "expiry", today: string): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return null;
  let year = 2000 + yy;
  if (kind === "birth") {
    const candidate = `${year}-${mm}-${dd}`;
    if (candidate > today) year -= 100;
  }
  return `${year}-${mm}-${dd}`;
}

function names(zone: string): { surname: string; givenNames: string } {
  const [sur = "", ...rest] = zone.split("<<");
  const words = (s: string) => s.split("<").filter(Boolean).join(" ");
  return { surname: words(sur), givenNames: words(rest.join("<<")) };
}

const sexOf = (c: string | undefined): DocumentSex | null => (c === "M" || c === "F" ? c : null);
const trimFill = (s: string) => s.replace(/<+$/, "");

function parseTd3(l1: string, l2: string, today: string): MrzData {
  const docNumber = l2.slice(0, 9);
  const birth = l2.slice(13, 19);
  const expiry = l2.slice(21, 27);
  const composite = l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43);
  const valid = checks(docNumber, l2[9]) && checks(birth, l2[19]) && checks(expiry, l2[27]) && checks(composite, l2[43]);
  return {
    format: "TD3",
    documentCode: trimFill(l1.slice(0, 2)),
    issuingState: toAlpha2(l1.slice(2, 5)),
    documentNumber: trimFill(docNumber),
    ...names(l1.slice(5)),
    birthDate: mrzDate(birth, "birth", today),
    sex: sexOf(l2[20]),
    nationality: toAlpha2(l2.slice(10, 13)),
    expiryDate: mrzDate(expiry, "expiry", today),
    valid,
  };
}

function parseTd1(l1: string, l2: string, l3: string, today: string): MrzData {
  // Número com mais de 9 caracteres: posição 14 = '<' e o resto (com o dígito
  // de controlo no fim) continua nos dados opcionais (ICAO 9303-5, nota j).
  let docNumber = l1.slice(5, 14);
  let docCheck = l1[14];
  if (docCheck === "<") {
    const overflow = trimFill(l1.slice(15, 30));
    docNumber = trimFill(docNumber) + overflow.slice(0, -1);
    docCheck = overflow.slice(-1);
  }
  const birth = l2.slice(0, 6);
  const expiry = l2.slice(8, 14);
  const composite = l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29);
  const valid = checks(docNumber, docCheck) && checks(birth, l2[6]) && checks(expiry, l2[14]) && checks(composite, l2[29]);
  return {
    format: "TD1",
    documentCode: trimFill(l1.slice(0, 2)),
    issuingState: toAlpha2(l1.slice(2, 5)),
    documentNumber: trimFill(docNumber),
    ...names(l3),
    birthDate: mrzDate(birth, "birth", today),
    sex: sexOf(l2[7]),
    nationality: toAlpha2(l2.slice(15, 18)),
    expiryDate: mrzDate(expiry, "expiry", today),
    valid,
  };
}

/**
 * Lê a MRZ a partir das linhas transcritas (por qualquer ordem de quebras).
 * Null quando o formato não é reconhecido (nem TD1 nem TD3).
 */
export function parseMrz(lines: readonly string[] | null | undefined, today: string): MrzData | null {
  if (!lines?.length) return null;
  const ls = lines.map(cleanLine).filter((l) => l.length >= 25);
  if (ls.length >= 2 && ls[0]!.length === 44 && ls[1]!.length === 44) return parseTd3(ls[0]!, ls[1]!, today);
  if (ls.length >= 3 && ls.slice(0, 3).every((l) => l.length === 30)) return parseTd1(ls[0]!, ls[1]!, ls[2]!, today);
  return null;
}
