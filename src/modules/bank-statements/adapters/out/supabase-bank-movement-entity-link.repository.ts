import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  BankMovementEntityLink,
  BankMovementEntityLinkRepositoryPort,
  LinkEntityType,
} from "../../domain/ports/out/bank-movement-entity-link-repository.port.js";

const SELECT_COLS =
  "id, movement_id, entity_type, entity_id, amount_cents, allocated_amount_cents, entity_label";

function mapRow(row: Record<string, unknown>): BankMovementEntityLink {
  return {
    id: row.id as string,
    movementId: row.movement_id as string,
    entityType: row.entity_type as LinkEntityType,
    entityId: row.entity_id as string,
    amountCents: row.amount_cents as number,
    allocatedAmountCents: row.allocated_amount_cents as number,
    entityLabel: row.entity_label as string,
  };
}

export class SupabaseBankMovementEntityLinkRepository
  implements BankMovementEntityLinkRepositoryPort
{
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async saveAll(organizationId: OrganizationId, links: BankMovementEntityLink[]): Promise<void> {
    if (links.length === 0) return;
    const rows = links.map((l) => ({
      id: l.id,
      movement_id: l.movementId,
      entity_type: l.entityType,
      entity_id: l.entityId,
      amount_cents: l.amountCents,
      allocated_amount_cents: l.allocatedAmountCents,
      entity_label: l.entityLabel,
    }));
    const { error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .insert(rows);
    if (error) throw new Error(error.message);
  }

  async findByMovementIds(
    organizationId: OrganizationId,
    movementIds: string[]
  ): Promise<BankMovementEntityLink[]> {
    if (movementIds.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select(SELECT_COLS)
      .in("movement_id", movementIds);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => mapRow(row as unknown as Record<string, unknown>));
  }

  async findByEntityIds(
    organizationId: OrganizationId,
    entityType: LinkEntityType,
    entityIds: string[]
  ): Promise<BankMovementEntityLink[]> {
    if (entityIds.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select(SELECT_COLS)
      .eq("entity_type", entityType)
      .in("entity_id", entityIds);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => mapRow(row as unknown as Record<string, unknown>));
  }

  async deleteByMovementId(organizationId: OrganizationId, movementId: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .delete()
      .eq("movement_id", movementId);
    if (error) throw new Error(error.message);
  }

  async findAllByEntityType(
    organizationId: OrganizationId,
    entityType: LinkEntityType
  ): Promise<BankMovementEntityLink[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select(SELECT_COLS)
      .eq("entity_type", entityType);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => mapRow(row as unknown as Record<string, unknown>));
  }

  async replaceOccurrenceLinks(organizationId: OrganizationId, movementId: string, links: BankMovementEntityLink[]): Promise<void> {
    await syncOccurrenceLinks(this.scopedQuery, organizationId, [{ movementId, links }]);
  }
}

/**
 * Deixa as ligações de ocorrência de cada movimento iguais às dadas (ADR-0051, escrita nos dois modelos):
 * apaga as que já não valem e acrescenta as que faltam. As de fatura e conta a pagar não são tocadas.
 */
export async function syncOccurrenceLinks(
  scopedQuery: ScopedQueryFactory,
  organizationId: OrganizationId,
  wanted: { movementId: string; links: BankMovementEntityLink[] }[],
): Promise<void> {
  if (wanted.length === 0) return;
  const movementIds = wanted.map((w) => w.movementId);
  const { data, error } = await scopedQuery(organizationId)
    .table("bank_movement_entity_links")
    .select("id, movement_id, entity_id")
    .eq("entity_type", "recurrence_occurrence")
    .in("movement_id", movementIds);
  if (error) throw new Error(error.message);
  const existing = (data ?? []) as unknown as { id: string; movement_id: string; entity_id: string }[];
  const keep = new Set(wanted.flatMap((w) => w.links.map((l) => `${w.movementId}:${l.entityId}`)));
  const stale = existing.filter((e) => !keep.has(`${e.movement_id}:${e.entity_id}`)).map((e) => e.id);
  if (stale.length > 0) {
    const del = await scopedQuery(organizationId).table("bank_movement_entity_links").delete().in("id", stale);
    if (del.error) throw new Error(del.error.message);
  }
  const have = new Set(existing.map((e) => `${e.movement_id}:${e.entity_id}`));
  const rows = wanted.flatMap((w) =>
    w.links
      .filter((l) => !have.has(`${w.movementId}:${l.entityId}`))
      .map((l) => ({
        id: l.id,
        movement_id: w.movementId,
        entity_type: "recurrence_occurrence",
        entity_id: l.entityId,
        amount_cents: l.amountCents,
        allocated_amount_cents: l.allocatedAmountCents,
        entity_label: l.entityLabel,
      })),
  );
  if (rows.length > 0) {
    const ins = await scopedQuery(organizationId).table("bank_movement_entity_links").upsert(rows, { onConflict: "movement_id,entity_id", ignoreDuplicates: true });
    if (ins.error) throw new Error(ins.error.message);
  }
}
