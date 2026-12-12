import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Regras financeiras de uma subcategoria (o que afeta e o que exige). */
export interface CategoryRulesDto {
  id: string;
  financialType: string;
  affectsDre: boolean;
  affectsCashflow: boolean;
  affectsProfitability: boolean;
  requiresChannel: boolean;
  requiresAllocation: boolean;
}

export interface CategoryLookupDto {
  id: string;
  code: string;
  name: string;
  financialType: string | null;
  groupId?: string;
  isActive?: boolean;
}

/** Subcategoria com o nome da categoria (grupo) e se está ativa (ela e o grupo). */
export interface CategoryCatalogEntryDto {
  id: string;
  code: string;
  name: string;
  groupName: string;
  isActive: boolean;
}

export interface SupplierLookupDto {
  id: string;
  name: string;
  nif: string | null;
  defaultCostCenterGroupId: string | null;
  defaultCostCenterCategoryId: string | null;
  defaultFinancialType: string | null;
  defaultLocationId?: string | null;
  defaultFinancialMode?: "single" | "by_item" | "by_values" | null;
  logoUrl?: string | null;
}

/**
 * Leituras da Base financeira para o módulo invoices (F6b-6): subcategorias, catálogo, fornecedores e
 * identidade da organização. Só este módulo lê `cost_center_*`, `suppliers` e `organizations` por elas.
 * Contrato igual ao que as Faturas usavam (o SQL veio de lá, sem alterações).
 */
export interface InvoiceLookupsPort {
  categoryRules(organizationId: OrganizationId, id: string): Promise<CategoryRulesDto | null>;
  categoriesByIds(organizationId: OrganizationId, ids: string[]): Promise<CategoryLookupDto[]>;
  categoryCatalog(organizationId: OrganizationId): Promise<CategoryCatalogEntryDto[]>;
  supplierByNif(organizationId: OrganizationId, nif: string): Promise<SupplierLookupDto | null>;
  supplierById(organizationId: OrganizationId, id: string): Promise<SupplierLookupDto | null>;
  suppliersByName(organizationId: OrganizationId, query: string): Promise<SupplierLookupDto[]>;
  allSuppliers(organizationId: OrganizationId): Promise<SupplierLookupDto[]>;
  /** Fornecedor para a sugestão por nome (só os campos por omissão de categoria). */
  supplierForHint(organizationId: OrganizationId, id: string): Promise<SupplierLookupDto | null>;
  organizationNif(organizationId: OrganizationId): Promise<string | null>;
  /** Fuso da organização (por omissão «Europe/Lisbon»). */
  organizationTimezone(organizationId: OrganizationId): Promise<string>;
}
