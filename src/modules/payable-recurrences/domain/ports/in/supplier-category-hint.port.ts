import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Sub-categoria das recorrências ativas de um fornecedor, para sugerir a categoria de uma fatura nova
 * (módulo invoices, F6b-6): só quando todas as recorrências com categoria concordam.
 */
export interface SupplierCategoryHintPort {
  forSupplier(organizationId: OrganizationId, supplierId: string): Promise<{ categoryId: string; recurrenceName: string } | null>;
}
