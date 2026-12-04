/**
 * Estado de pagamento único (ADR-0047 + adenda de 2026-12-04, CONTEXT.md «Estado de pagamento»).
 * Função pura, sempre derivada — nunca guardada. É a mesma regra do protótipo do novo Financeiro
 * (frontend `finance-v2/domain/entities/payment-state.ts`); as duas têm de dar o mesmo resultado.
 *
 * Precedência:
 * 1. notas de crédito cobrem tudo → Paga por compensação (final, sem banco);
 * 2. banco (+ compensação) cobre tudo → Paga ✓;
 * 3. pagamento registado à mão que fecha o que falta → fora do banco (final) ou a confirmar no banco;
 * 4. pago só em parte (banco, compensação ou valor parcial à mão) → Paga parcialmente, falta o resto;
 * 5. senão Por pagar / Em atraso (vencimento antes de hoje; vence hoje não está atrasado).
 * Valores em cêntimos (magnitudes).
 */

export type ManualPaymentMethod = "company_account" | "off_bank";

export interface ManualPayment {
  method: ManualPaymentMethod;
  /** YYYY-MM-DD */
  date: string;
  /** Valor pago à mão (parcial). Ausente = pagou tudo o que faltava. */
  amountCents?: number;
}

export interface PaymentFacts {
  totalCents: number;
  /** Soma das alocações de movimentos bancários (a prova do pagamento). */
  bankMatchedCents: number;
  manualPayment: ManualPayment | null;
  /** YYYY-MM-DD ou null (sem vencimento). */
  dueDate: string | null;
  /** Notas de crédito aplicadas (compensação, sem dinheiro a sair). */
  compensatedCents?: number;
}

export type PaymentState =
  | { kind: "to_pay"; remainingCents: number }
  | { kind: "overdue"; remainingCents: number }
  | { kind: "partially_paid"; remainingCents: number }
  | { kind: "paid_pending_bank"; paidOn: string }
  | { kind: "paid_confirmed" }
  | { kind: "paid_off_bank"; paidOn: string }
  | { kind: "paid_compensated" };

export type PaymentStateKind = PaymentState["kind"];

export const PAYMENT_STATE_LABEL: Record<PaymentStateKind, string> = {
  to_pay: "Por pagar",
  overdue: "Em atraso",
  partially_paid: "Paga parcialmente",
  paid_pending_bank: "Paga · a confirmar no banco",
  paid_confirmed: "Paga",
  paid_off_bank: "Paga fora do banco",
  paid_compensated: "Paga por compensação",
};

export function derivePaymentState(facts: PaymentFacts, today: string): PaymentState {
  const total = Math.abs(facts.totalCents);
  const matched = Math.min(Math.abs(facts.bankMatchedCents), total);
  const compensated = Math.min(Math.abs(facts.compensatedCents ?? 0), total);

  if (total > 0 && compensated >= total) return { kind: "paid_compensated" };
  const covered = Math.min(matched + compensated, total);
  if (total > 0 && covered >= total) return { kind: "paid_confirmed" };

  const manual = facts.manualPayment;
  if (manual) {
    const paidByHand = Math.min(manual.amountCents ?? total - covered, total - covered);
    if (covered + paidByHand >= total) {
      return manual.method === "off_bank" ? { kind: "paid_off_bank", paidOn: manual.date } : { kind: "paid_pending_bank", paidOn: manual.date };
    }
    return { kind: "partially_paid", remainingCents: total - covered - paidByHand };
  }
  if (covered > 0) return { kind: "partially_paid", remainingCents: total - covered };
  if (facts.dueDate && facts.dueDate < today) return { kind: "overdue", remainingCents: total };
  return { kind: "to_pay", remainingCents: total };
}

/** O que ainda está em dívida neste estado. */
export function outstandingCents(state: PaymentState): number {
  return state.kind === "to_pay" || state.kind === "overdue" || state.kind === "partially_paid" ? state.remainingCents : 0;
}

/** Meios guardados no texto livre `payment_method` que não passam pelo banco (numerário). */
const OFF_BANK_METHODS = new Set(["cash", "numerario", "dinheiro"]);

/**
 * Dados antigos → pagamento manual: a fatura «paga» à mão (status `paid`) passa a ser um pagamento
 * registado; o meio sai do texto livre (numerário = fora do banco, tudo o resto = conta da empresa,
 * a confirmar pelo extrato). Sem status `paid` não há pagamento manual.
 */
export function legacyManualPayment(settled: boolean, paidOn: string | null, paymentMethod: string | null, fallbackDate: string): ManualPayment | null {
  if (!settled) return null;
  const norm = (paymentMethod ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return { method: OFF_BANK_METHODS.has(norm) ? "off_bank" : "company_account", date: paidOn ?? fallbackDate };
}
