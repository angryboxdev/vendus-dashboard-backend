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
 * Data de corte (decisão de 2026-12-04): um pagamento à mão pela conta da empresa ANTES de
 * `historicalBefore`, sem movimento que o prove, fica «Paga (histórico)» — final, não fica à espera
 * do extrato. A partir da data de corte, a regra nova vale sem exceções.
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
  /** YYYY-MM-DD: data de corte do histórico (ver `HISTORICAL_CUTOFF`). */
  historicalBefore?: string;
}

/** Data de corte do histórico (decisão de 2026-12-04): pagamentos à mão antes dela não esperam pelo banco. */
export const HISTORICAL_CUTOFF = "2026-12-01";

export type PaymentState =
  | { kind: "to_pay"; remainingCents: number }
  | { kind: "overdue"; remainingCents: number }
  | { kind: "partially_paid"; remainingCents: number }
  | { kind: "paid_pending_bank"; paidOn: string }
  | { kind: "paid_confirmed" }
  | { kind: "paid_off_bank"; paidOn: string }
  | { kind: "paid_compensated" }
  | { kind: "paid_historical"; paidOn: string };

export type PaymentStateKind = PaymentState["kind"];

export const PAYMENT_STATE_LABEL: Record<PaymentStateKind, string> = {
  to_pay: "Por pagar",
  overdue: "Em atraso",
  partially_paid: "Paga parcialmente",
  paid_pending_bank: "Paga · a confirmar no banco",
  paid_confirmed: "Paga",
  paid_off_bank: "Paga fora do banco",
  paid_compensated: "Paga por compensação",
  paid_historical: "Paga (histórico)",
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
      if (manual.method === "off_bank") return { kind: "paid_off_bank", paidOn: manual.date };
      if (facts.historicalBefore && manual.date < facts.historicalBefore) return { kind: "paid_historical", paidOn: manual.date };
      return { kind: "paid_pending_bank", paidOn: manual.date };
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
  // fallbackDate: sem data de pagamento guardada, usa-se a da fatura (nunca «hoje», que fugiria ao corte).
  if (!settled) return null;
  const norm = (paymentMethod ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return { method: OFF_BANK_METHODS.has(norm) ? "off_bank" : "company_account", date: paidOn ?? fallbackDate };
}

/** O que uma fatura guarda sobre pagamentos à mão (estrutural: serve à entidade `Invoice`). */
export interface ManualPaymentSource {
  invoiceDate: Date;
  paidAt: Date | null;
  paymentMethod: string | null;
  /** Fase 1: meio escolhido ao registar (null = inferir do texto livre, dados antigos). */
  paymentChannel?: ManualPaymentMethod | null;
  /** Fase 1: soma dos pagamentos parciais à mão. */
  manualPaidCents?: number | null;
}

/**
 * Pagamento à mão de uma fatura, para `derivePaymentState`:
 * - marcada paga (`settled`) → pagou tudo o que faltava; meio = o registado ou, nos dados antigos, inferido;
 * - senão, pagamentos parciais registados (`manualPaidCents`) → pagamento parcial com esse valor;
 * - senão, nenhum.
 */
export function manualPaymentOf(inv: ManualPaymentSource, settled: boolean): ManualPayment | null {
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const paidOn = inv.paidAt ? ymd(inv.paidAt) : null;
  if (settled) {
    const legacy = legacyManualPayment(true, paidOn, inv.paymentMethod, ymd(inv.invoiceDate))!;
    return inv.paymentChannel ? { ...legacy, method: inv.paymentChannel } : legacy;
  }
  if (inv.manualPaidCents && inv.manualPaidCents > 0) {
    return { method: inv.paymentChannel ?? "company_account", date: paidOn ?? ymd(inv.invoiceDate), amountCents: inv.manualPaidCents };
  }
  return null;
}

/**
 * Estado de pagamento de uma fatura (a regra única, com a data de corte do histórico), a partir do
 * documento do razão (`buildLedgerDocuments`: total, o que o banco cobriu, se está liquidada, vencimento).
 */
export function invoicePaymentState(
  inv: ManualPaymentSource,
  doc: { totalCents: number; allocatedCents: number; settled: boolean; dueDate: string | null },
  today: string,
): PaymentState {
  return derivePaymentState(
    { totalCents: doc.totalCents, bankMatchedCents: doc.allocatedCents, manualPayment: manualPaymentOf(inv, doc.settled), dueDate: doc.dueDate, historicalBefore: HISTORICAL_CUTOFF },
    today,
  );
}
