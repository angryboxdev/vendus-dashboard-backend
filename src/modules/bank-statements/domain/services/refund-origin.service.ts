import type { BankMovement } from "../entities/bank-movement.js";
import { recurringMatchText } from "../utils/bank-description.js";

/** Até quantos dias antes da devolução se procura o gasto original. */
export const REFUND_LOOKBACK_DAYS = 120;
const DAY_MS = 86_400_000;

/** Palavras que não identificam quem devolveu (envelope do banco, localidades, «compra», «rever»…). */
const NOT_IDENTIFYING = new Set([
  "compra", "rever", "devol", "estorno", "reemb", "reembolso", "trf", "imed", "pagamento", "serv", "servico",
  "vila", "nova", "porto", "gaia", "lisboa", "internet", "com", "www", "prt",
]);

const identifying = (description: string) =>
  new Set(recurringMatchText(description).split(" ").filter((t) => t.length >= 4 && !NOT_IDENTIFYING.has(t)));

/**
 * O gasto que uma entrada devolve (2026-12-07): uma saída ANTERIOR (até 120 dias) com uma palavra
 * identificadora em comum na descrição («makro», «generali», «selo») e valor igual ou maior (uma
 * devolução nunca excede a compra). Prefere o mesmo valor exato (estorno/reversão), depois mais
 * palavras em comum, depois a mais recente. Devolve null se nada servir — o utilizador escolhe.
 */
export function findRefundOrigin(credit: BankMovement, candidates: readonly BankMovement[]): BankMovement | null {
  const words = identifying(credit.description);
  if (words.size === 0) return null;
  const creditTime = credit.bookingDate.getTime();
  let best: { m: BankMovement; exact: boolean; shared: number } | null = null;
  for (const m of candidates) {
    if (m.movementType !== "debit" || m.id === credit.id) continue;
    const age = creditTime - m.bookingDate.getTime();
    if (age < 0 || age > REFUND_LOOKBACK_DAYS * DAY_MS) continue;
    if (m.amount < credit.amount) continue;
    const shared = [...identifying(m.description)].filter((t) => words.has(t)).length;
    if (shared === 0) continue;
    const exact = m.amount === credit.amount;
    const better =
      !best ||
      (exact !== best.exact ? exact : shared !== best.shared ? shared > best.shared : m.bookingDate.getTime() > best.m.bookingDate.getTime());
    if (better) best = { m, exact, shared };
  }
  return best?.m ?? null;
}
