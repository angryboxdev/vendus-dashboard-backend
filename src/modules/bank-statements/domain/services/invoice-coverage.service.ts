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
