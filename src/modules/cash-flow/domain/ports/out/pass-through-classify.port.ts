import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Categoria «Passagens (entra e sai)» do catálogo (financial-base), criada se faltar. */
export interface PassThroughCategoryPort {
  ensure(organizationId: OrganizationId): Promise<{ groupId: string; categoryId: string }>;
}

/** Justifica um movimento do banco com uma categoria (bank-statements). */
export interface MovementJustifyPort {
  justify(organizationId: OrganizationId, movementId: string, input: { groupId: string; categoryId: string; notes: string }): Promise<void>;
}
