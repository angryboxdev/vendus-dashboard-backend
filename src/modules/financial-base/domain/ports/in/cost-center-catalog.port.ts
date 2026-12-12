import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface CostCenterCatalogDto {
  groups: { id: string; code: string; name: string; sortOrder: number }[];
  categories: { id: string; groupId: string; code: string; name: string; financialType: string }[];
}

/**
 * Catálogo de centros de custo da organização (grupos e categorias, incluindo inativos), para o módulo
 * cash-flow (F6b-3): só este módulo lê `cost_center_groups` e `cost_center_categories`.
 */
export interface GetCostCenterCatalogPort {
  execute(organizationId: OrganizationId): Promise<CostCenterCatalogDto>;
}
