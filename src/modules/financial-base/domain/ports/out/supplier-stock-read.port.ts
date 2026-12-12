import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Linha das Compras por rever conciliada com um artigo de stock (custo por unidade base, cêntimos). */
export interface SupplierStockPurchase {
  invoiceId: string;
  stockItemId: string;
  itemName: string;
  baseUnit: string;
  unitCostPerBaseUnitCents: number;
}

/**
 * O que a ficha do fornecedor precisa do Stock: nomes dos artigos e compras conciliadas das faturas.
 *
 * «Porta aberta» (F6b-8): por agora servida por `SupabaseSupplierStockReadAdapter`, que ainda lê as tabelas do
 * Stock diretamente. Quando se tratarem as fronteiras do Stock, troca-se só esse adapter por um que delegue
 * numa porta de entrada do módulo de Stock — este contrato e quem o usa não mudam.
 */
export interface SupplierStockReadPort {
  /** Nome de cada artigo pedido (os inexistentes ficam de fora). */
  itemNames(organizationId: OrganizationId, stockItemIds: string[]): Promise<Map<string, string>>;
  /** Compras por rever das faturas (sem anuladas/excluídas), só linhas conciliadas com artigo e com custo. */
  purchasesForInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<SupplierStockPurchase[]>;
}
