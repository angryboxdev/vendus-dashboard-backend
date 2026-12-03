import type { IdentityDocumentKind } from "../entities/identity-document.js";
import { isValidPtNif, isValidPtNiss } from "./identity-reading.service.js";
import { parseMrz } from "./mrz.js";

/**
 * Regras puras para o texto lido por OCR (leitura local, sem IA): encontrar
 * e reparar a MRZ, escolher NIF/NISS pelos dígitos de controlo e reconhecer o
 * tipo de documento pelo texto impresso. Nada aqui conhece a biblioteca de OCR.
 */

const normalizeLine = (raw: string) =>
  raw
    .toUpperCase()
    .replace(/[«‹＜]/g, "<")
    .replace(/[^A-Z0-9<]/g, "");

/** Linhas que parecem da MRZ: compridas e com pelo menos dois «<». */
export function looksLikeMrzLine(raw: string): boolean {
  const l = normalizeLine(raw);
  return l.length >= 25 && (l.match(/</g) ?? []).length >= 2;
}

/** Confusões típicas do OCR em posições que só podem ter dígitos. */
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8", "<": "0" };
const digitsAt = (s: string, ranges: [number, number][]) => {
  const a = s.split("");
  for (const [from, to] of ranges) for (let i = from; i < to && i < a.length; i++) if (!/\d/.test(a[i]!)) a[i] = TO_DIGIT[a[i]!] ?? a[i]!;
  return a.join("");
};

/** O preenchimento «<<<<» no fim de uma zona é muitas vezes lido como K/L/C/X. */
const fixFiller = (s: string) => s.replace(/<[<KLCX]*$/, (m) => "<".repeat(m.length));
const fit = (s: string, width: number) => (fixFiller(s).replace(/<+$/, "") + "<".repeat(width)).slice(0, width);

/** Linha com o dígito composto no fim: corpo + último carácter ('?' se não for dígito). */
function splitComposite(l: string, width: number, fixedLen: number): string {
  const fixed = l.slice(0, fixedLen);
  const rest = l.slice(fixedLen);
  const last = rest.slice(-1);
  const middle = fit(rest.slice(0, -1), width - fixedLen - 1);
  return fixed + middle + (/\d/.test(last) ? last : "?");
}

/**
 * Repara a MRZ lida por OCR e devolve as linhas que validam (dígitos de
 * controlo), ou as melhores possíveis. TD1 (cartões, 3×30) e TD3
 * (passaporte, 2×44). Null se não houver MRZ reconhecível.
 */
export function repairMrz(rawLines: string[], today: string): string[] | null {
  const lines = rawLines.map(normalizeLine).filter((l) => l.length >= 25);
  let candidate: string[] | null = null;
  if (lines.length >= 3) {
    const [l1, l2, l3] = lines.slice(-3) as [string, string, string];
    candidate = [fit(l1, 30), digitsAt(splitComposite(l2, 30, 18), [[0, 7], [8, 15]]), fit(l3, 30)];
  } else if (lines.length === 2) {
    const [l1, l2] = lines as [string, string];
    candidate = [fit(l1, 44), digitsAt(splitComposite(l2, 44, 28), [[9, 10], [13, 20], [21, 28]])];
  }
  if (!candidate) return null;
  const valid = (ls: string[]) => parseMrz(ls, today)?.valid === true;
  if (valid(candidate)) return candidate;
  // Dígito composto ilegível: o único que fecha os dígitos de controlo é o certo.
  const i = 1; // o dígito composto está sempre na 2.ª linha (TD1 e TD3)
  const line = candidate[i]!;
  for (let d = 0; d <= 9; d++) {
    const tryLines = [...candidate];
    tryLines[i] = line.slice(0, -1) + d;
    if (valid(tryLines)) return tryLines;
  }
  return candidate.map((l) => l.replace("?", "<"));
}

/**
 * NIF e NISS entre os números lidos (várias leituras da mesma zona): só
 * contam os que passam o dígito de controlo; ganha o mais lido.
 */
export function pickPersonalNumbers(texts: string[]): { nif: string | null; niss: string | null; nifVotes: number; nissVotes: number } {
  const votes = new Map<string, number>();
  for (const t of texts) for (const n of t.match(/\d+/g) ?? []) if ((n.length === 9 && isValidPtNif(n)) || (n.length === 11 && isValidPtNiss(n))) votes.set(n, (votes.get(n) ?? 0) + 1);
  const best = (len: number) => [...votes].filter(([n]) => n.length === len).sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const [nif, nifVotes] = best(9);
  const [niss, nissVotes] = best(11);
  return { nif, niss, nifVotes, nissVotes };
}

/** Tipo pelo texto impresso (ex.: só a frente, sem MRZ). */
export function kindFromText(text: string): IdentityDocumentKind | null {
  // Só letras, sem espaços: o OCR junta e separa palavras ao acaso.
  const t = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, "");
  if (/TITULODERESID|RESIDENCEPERMIT|AUTORIZACAODERESID/.test(t) || (t.includes("TITULO") && t.includes("RESIDEN"))) return "titulo_residencia";
  if (/CARTAODECIDADAO|CITIZENCARD/.test(t)) return "cartao_cidadao";
  if (/PASSAPORTE|PASSPORT|PASAPORTE/.test(t)) return "passaporte";
  return null;
}
