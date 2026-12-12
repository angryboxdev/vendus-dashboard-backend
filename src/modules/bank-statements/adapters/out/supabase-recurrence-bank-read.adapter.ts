import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { RecurrenceLinkedMovementDto } from "../../domain/ports/in/recurrence-read.port.js";
import type { RecurrenceBankStorePort } from "../../domain/ports/out/recurrence-bank-store.port.js";

interface LinkRow {
  movement_id: string;
  entity_id: string;
}

interface AllocationRow {
  entity_id: string;
  allocated_amount_cents: number;
}

interface BankMovementRow {
  id: string;
  booking_date: string;
  amount: number;
  description: string;
}

const IN_CHUNK = 200;

/**
 * Ligações e movimentos (só leitura) para as Recorrências. SQL vindo do payable-recurrences (F6b-5), igual
 * (as duas leituras eram adapters separados lá; a soma do valor ligado continua com sinal e sem lotes).
 */
export class SupabaseRecurrenceBankReadAdapter implements RecurrenceBankStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async movementsByOccurrence(
    organizationId: OrganizationId,
    occurrenceIds: string[],
  ): Promise<Map<string, RecurrenceLinkedMovementDto[]>> {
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

    const result = new Map<string, RecurrenceLinkedMovementDto[]>();
    for (const link of links) {
      const row = movements.get(link.movement_id);
      if (!row) continue;
      const movement: RecurrenceLinkedMovementDto = {
        id: row.id,
        bookingDate: row.booking_date.slice(0, 10),
        amountCents: row.amount,
        description: row.description,
      };
      result.set(link.entity_id, [...(result.get(link.entity_id) ?? []), movement]);
    }
    return result;
  }

  async allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>> {
    if (invoiceIds.length === 0) return new Map();

    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select("entity_id, allocated_amount_cents")
      .eq("entity_type", "invoice")
      .in("entity_id", invoiceIds);

    if (error) throw new Error(error.message);

    const result = new Map<string, number>();
    for (const row of (data ?? []) as unknown as AllocationRow[]) {
      result.set(row.entity_id, (result.get(row.entity_id) ?? 0) + row.allocated_amount_cents);
    }
    return result;
  }
}
