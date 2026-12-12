import { rangeCoverage } from "./statement-coverage.service.js";

/**
 * Fatura «Paga · a confirmar no banco» (F4 do Financeiro interligado, D3/D4): o que se sabe do extrato.
 * Puro: sem relógio nem I/O.
 *
 * - `movement_found` — há movimento(s) compatível(eis) por conciliar: confirmar com 1 clique (nunca sozinho);
 * - `no_movement_in_statement` — o extrato já cobre a data do pagamento (e os dias seguintes, para a
 *   transferência chegar) e não há movimento compatível: rever o pagamento (D4 — nunca por prazo fixo);
 * - `waiting_statement` — o extrato ainda não cobre esses dias: nada a fazer, espera-se pela importação.
 */
export type BankConfirmationState = "movement_found" | "no_movement_in_statement" | "waiting_statement";

/**
 * Dias depois da data do pagamento em que o débito ainda pode aparecer no extrato (transferências e
 * débitos levam até alguns dias úteis). Só se avisa «sem movimento» com o extrato a cobrir estes dias todos.
 */
export const BANK_CONFIRMATION_DAYS_AFTER = 5;

const DAY = 86_400_000;
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Janela do extrato que tem de estar coberta: do dia do pagamento a `BANK_CONFIRMATION_DAYS_AFTER` dias depois. */
export function confirmationWindow(paidAt: string): { from: string; to: string } {
  return { from: paidAt, to: addDays(paidAt, BANK_CONFIRMATION_DAYS_AFTER) };
}

export interface ConfirmationAccountCoverage {
  /** Períodos dos extratos importados desta conta. */
  periods: { start: Date; end: Date }[];
  /** Dias com movimentos importados nesta conta (`YYYY-MM-DD`). */
  movementDays: string[];
}

/**
 * Estado da confirmação de UMA fatura. `accounts` = as contas por onde o pagamento pode ter saído (a
 * indicada ao marcar paga ou, sem ela, todas as ativas): só há «sem movimento» quando TODAS cobrem a janela.
 */
export function bankConfirmationState(input: { paidAt: string; hasCompatibleMovement: boolean; accounts: ConfirmationAccountCoverage[] }): BankConfirmationState {
  if (input.hasCompatibleMovement) return "movement_found";
  if (input.accounts.length === 0) return "waiting_statement";
  const { from, to } = confirmationWindow(input.paidAt);
  const allCovered = input.accounts.every((a) => {
    const c = rangeCoverage(a.periods, from, to, a.movementDays);
    return c.totalDays > 0 && c.coveredDays === c.totalDays;
  });
  return allCovered ? "no_movement_in_statement" : "waiting_statement";
}
