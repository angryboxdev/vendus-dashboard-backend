import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Tipos de documento que um movimento pode provar (ADR-0051: um só modelo de ligação). */
export type LinkEntityType = "invoice" | "payable_entry" | "recurrence_occurrence";

export interface BankMovementEntityLink {
  id: string;
  movementId: string;
  entityType: LinkEntityType;
  entityId: string;
  amountCents: number;           // entity's total at time of reconciliation (historical reference)
  allocatedAmountCents: number;  // portion of the movement's amount allocated to this entity
  entityLabel: string;           // e.g. "Galp Energia — FT 2026/42"
}

export interface BankMovementEntityLinkRepositoryPort {
  saveAll(organizationId: OrganizationId, links: BankMovementEntityLink[]): Promise<void>;
  /** Bulk load — returns all links for the given movement IDs. */
  findByMovementIds(organizationId: OrganizationId, movementIds: string[]): Promise<BankMovementEntityLink[]>;
  /** Returns all links where entity_type matches and entity_id is in the given list. */
  findByEntityIds(
    organizationId: OrganizationId,
    entityType: LinkEntityType,
    entityIds: string[]
  ): Promise<BankMovementEntityLink[]>;
  /** Deletes all entity links for a movement (used when re-reconciling). */
  deleteByMovementId(organizationId: OrganizationId, movementId: string): Promise<void>;
  /**
   * Returns ALL links for the given entity type (no ID filter).
   * Used to find partially-reconciled entities by open balance.
   */
  findAllByEntityType(
    organizationId: OrganizationId,
    entityType: LinkEntityType
  ): Promise<BankMovementEntityLink[]>;
  /** Ligações de ocorrência de um movimento: substitui-as pelas dadas (escrita nos dois modelos, ADR-0051). */
  replaceOccurrenceLinks(organizationId: OrganizationId, movementId: string, links: BankMovementEntityLink[]): Promise<void>;
}
