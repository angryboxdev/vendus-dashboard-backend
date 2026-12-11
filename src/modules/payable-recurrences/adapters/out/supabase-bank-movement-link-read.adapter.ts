import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  BankMovementLinkReadPort,
  LinkedBankMovement,
} from "../../domain/ports/out/bank-movement-link-read.port.js";

interface LinkRow {
  movement_id: string;
  entity_id: string;
}

interface BankMovementRow {
  id: string;
  booking_date: string;
  amount: number;
  description: string;
}

const IN_CHUNK = 200;

/**
 * Movimentos associados a ocorrências, pela tabela de ligações (ADR-0051: um só modelo de ligação —
 * antes lia `bank_movements.matched_entity_*`, que passou a ser só para sugestões).
 */
export class SupabaseBankMovementLinkReadAdapter implements BankMovementLinkReadPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findByOccurrenceIds(
    organizationId: OrganizationId,
    occurrenceIds: string[],
  ): Promise<Map<string, LinkedBankMovement[]>> {
    if (occurrenceIds.length === 0) return new Map();

    const links: LinkRow[] = [];
    for (let i = 0; i < occurrenceIds.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movement_entity_links")
        .select("movement_id, entity_id")
        .eq("entity_type", "recurrence_occurrence")
        .in("entity_id", occurrenceIds.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      links.push(...((data ?? []) as unknown as LinkRow[]));
    }
    if (links.length === 0) return new Map();

    const movementIds = [...new Set(links.map((l) => l.movement_id))];
    const movements = new Map<string, BankMovementRow>();
    for (let i = 0; i < movementIds.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movements")
        .select("id, booking_date, amount, description")
        .in("id", movementIds.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      for (const row of (data ?? []) as unknown as BankMovementRow[]) movements.set(row.id, row);
    }

    const result = new Map<string, LinkedBankMovement[]>();
    for (const link of links) {
      const row = movements.get(link.movement_id);
      if (!row) continue;
      const movement: LinkedBankMovement = {
        id: row.id,
        bookingDate: row.booking_date.slice(0, 10),
        amountCents: row.amount,
        description: row.description,
      };
      result.set(link.entity_id, [...(result.get(link.entity_id) ?? []), movement]);
    }
    return result;
  }
}
