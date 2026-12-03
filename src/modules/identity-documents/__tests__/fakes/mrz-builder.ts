import { checkDigit } from "../../domain/services/mrz.js";

/** Monta uma MRZ TD3 sintética com os dígitos de controlo certos. */
export function buildTd3(o: { surname: string; given: string; number: string; nationality: string; birth: string; sex: string; expiry: string }): string[] {
  const pad = (s: string, n: number) => (s + "<".repeat(n)).slice(0, n);
  const l1 = pad(`P<${o.nationality}${o.surname.replace(/ /g, "<")}<<${o.given.replace(/ /g, "<")}`, 44);
  const num = pad(o.number, 9);
  const personal = "<".repeat(14);
  const body = `${num}${checkDigit(num)}${o.nationality}${o.birth}${checkDigit(o.birth)}${o.sex}${o.expiry}${checkDigit(o.expiry)}${personal}${checkDigit(personal)}`;
  const composite = body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 43);
  return [l1, body + checkDigit(composite)];
}
