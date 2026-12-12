/** Tolerância (cêntimos) para considerar um documento totalmente coberto pelos movimentos associados. */
export const INVOICE_COVERAGE_TOLERANCE_CENTS = 1;

export type InvoiceCoverage = "none" | "partial" | "full";

/**
 * Quanto do documento está coberto pelos movimentos associados. Sempre em valor absoluto: as notas de
 * crédito guardam totais negativos e, sem isto, qualquer associação parcial contava como cobertura total
 * (o mesmo cálculo que a função SQL da liquidação agrupada já fazia com `abs()`).
 */
export function invoiceCoverage(allocatedCents: number, totalWithVatCents: number): InvoiceCoverage {
  const allocated = Math.abs(allocatedCents);
  if (allocated === 0) return "none";
  return allocated >= Math.abs(totalWithVatCents) - INVOICE_COVERAGE_TOLERANCE_CENTS ? "full" : "partial";
}

export type InvoiceReconciliationStatus = "none" | "pending_reconciliation" | "partially_reconciled" | "reconciled";

/**
 * O estado de conciliação que a fatura devia ter, pelas ligações reais (a regra de conciliar / anular,
 * F1 do Financeiro interligado): coberta → `reconciled`; em parte → `partially_reconciled`; sem nenhum
 * movimento → `pending_reconciliation` se está paga à mão (a confirmar no banco), senão `none`.
 */
export function expectedReconciliationStatus(coverage: InvoiceCoverage, paid: boolean): InvoiceReconciliationStatus {
  if (coverage === "full") return "reconciled";
  if (coverage === "partial") return "partially_reconciled";
  return paid ? "pending_reconciliation" : "none";
}
