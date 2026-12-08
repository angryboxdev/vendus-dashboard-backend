/**
 * As linhas desta fatura fazem falta? (decisão do utilizador, 2026-12-06: ler linhas automaticamente,
 * mas só pagar a IA quando as linhas mudam a classificação.)
 *
 * Decide-se pelo histórico do fornecedor NESTA empresa — nada de listas fixas, para servir qualquer
 * fornecedor de qualquer cliente:
 * - poucas faturas confirmadas (menos de `MIN_HISTORY`) → sim: ainda se está a aprender;
 * - mais de uma categoria no histórico (faturas mistas, ou que mudam de fatura para fatura) → sim;
 * - sempre a mesma categoria → não: fica a categoria aprendida, sem IA.
 * Cada fatura confirmada entra no histórico: uma correção do utilizador muda a decisão seguinte.
 *
 * Nos dados da Angry Box (2026-12-06): 31 de 42 fornecedores tiveram sempre a mesma categoria; as
 * faturas mistas (10%) concentram-se em grossistas (Makro, Castro & Linhares, BCM).
 */
export const MIN_HISTORY = 3;

/** Uma fatura confirmada do fornecedor: as categorias das suas linhas (ou a da fatura, sem linhas). */
export interface SupplierInvoiceCategories {
  categoryIds: readonly string[];
}

export function supplierNeedsLines(history: readonly SupplierInvoiceCategories[]): boolean {
  if (history.length < MIN_HISTORY) return true;
  const all = new Set(history.flatMap((h) => h.categoryIds));
  return all.size !== 1;
}
