import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  FinanceCreditDto,
  FinanceDayMovementDto,
  FinanceDebitDto,
  FinanceMovementLinkDto,
} from "../../domain/ports/in/finance-read.port.js";
import type { MovementFinanceStorePort } from "../../domain/ports/out/movement-finance-store.port.js";

const PAGE_SIZE = 1000;
const IN_CHUNK = 200;
const COLUMNS =
  "id, booking_date, amount, description, reconciliation_status, justification_type, matched_entity_type, matched_entity_id, cost_center_group_id, cost_center_category_id, vat_rate, vat_included";

interface MovementRow {
  id: string;
  booking_date: string;
  amount: number;
  description: string;
  reconciliation_status: string;
  justification_type: string | null;
  matched_entity_type: string | null;
  matched_entity_id: string | null;
  cost_center_group_id: string | null;
  cost_center_category_id: string | null;
  vat_rate: number | string | null;
  vat_included: boolean | null;
}

interface LinkRow {
  movement_id: string;
  entity_type: "invoice" | "payable_entry" | "recurrence_occurrence";
  entity_id: string;
  amount_cents: number | null;
  allocated_amount_cents: number | null;
}

/**
 * Leituras (só leitura) de `bank_movements` e das ligações a documentos para o Fluxo de caixa / DRE.
 * SQL vindo do módulo cash-flow (F6b-3), igual.
 */
export class SupabaseMovementFinanceReadAdapter implements MovementFinanceStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async listDebits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceDebitDto[]> {
    const rows = await this.rows(organizationId, "debit", from, to);
    const links = await this.links(organizationId, rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id,
      date: r.booking_date.slice(0, 10),
      amountCents: Math.abs(r.amount),
      description: r.description ?? "",
      reconciliationStatus: r.reconciliation_status,
      justificationType: r.justification_type,
      matchedEntityType: r.matched_entity_type,
      matchedEntityId: r.matched_entity_id,
      groupId: r.cost_center_group_id,
      categoryId: r.cost_center_category_id,
      vatRate: r.vat_rate === null || r.vat_rate === undefined ? null : Number(r.vat_rate),
      vatIncluded: r.vat_included,
      links: links.get(r.id) ?? [],
    }));
  }

  async listCredits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceCreditDto[]> {
    const rows = await this.rows(organizationId, "credit", from, to);
    return rows.map((r) => ({
      id: r.id,
      date: r.booking_date.slice(0, 10),
      amountCents: Math.abs(r.amount),
      description: r.description ?? "",
      reconciliationStatus: r.reconciliation_status,
      justificationType: r.justification_type,
      groupId: r.cost_center_group_id,
      categoryId: r.cost_center_category_id,
      vatRate: r.vat_rate === null || r.vat_rate === undefined ? null : Number(r.vat_rate),
      vatIncluded: r.vat_included,
    }));
  }

  async allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>> {
    const allocated = new Map<string, number>();
    for (let i = 0; i < invoiceIds.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movement_entity_links")
        .select("entity_type, entity_id, allocated_amount_cents")
        .in("entity_id", invoiceIds.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      for (const l of (data ?? []) as unknown as { entity_type: string; entity_id: string; allocated_amount_cents: number | string }[]) {
        if (l.entity_type === "invoice") allocated.set(l.entity_id, (allocated.get(l.entity_id) ?? 0) + Math.abs(Number(l.allocated_amount_cents)));
      }
    }
    return allocated;
  }

  async lastDayMovements(organizationId: OrganizationId, accountId: string, date: string, inclusive: boolean): Promise<FinanceDayMovementDto[] | null> {
    const base = this.scopedQuery(organizationId).table("bank_movements").select("booking_date").eq("bank_account_id", accountId);
    const last = await (inclusive ? base.lte("booking_date", date) : base.lt("booking_date", date)).order("booking_date", { ascending: false }).limit(1);
    if (last.error) throw new Error(last.error.message);
    const day = ((last.data ?? []) as unknown as { booking_date: string }[])[0]?.booking_date?.slice(0, 10);
    if (!day) return null;
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movements")
      .select("booking_date, amount, movement_type, balance_after, created_at")
      .eq("bank_account_id", accountId)
      .eq("booking_date", day)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    type DayRow = { booking_date: string; amount: number; movement_type: string; balance_after: number | null; created_at: string };
    return ((data ?? []) as unknown as DayRow[])
      .filter((m) => m.balance_after !== null)
      .map((m) => ({ signedCents: m.movement_type === "credit" ? Math.abs(m.amount) : -Math.abs(m.amount), balanceAfterCents: Number(m.balance_after) }));
  }

  private async rows(organizationId: OrganizationId, type: "debit" | "credit", from: string, to: string): Promise<MovementRow[]> {
    // Paginado: o PostgREST corta em 1000 linhas.
    const rows: MovementRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movements")
        .select(COLUMNS)
        .eq("movement_type", type)
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as unknown as MovementRow[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
    return rows;
  }

  private async links(organizationId: OrganizationId, movementIds: string[]): Promise<Map<string, FinanceMovementLinkDto[]>> {
    const result = new Map<string, FinanceMovementLinkDto[]>();
    for (let i = 0; i < movementIds.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movement_entity_links")
        .select("movement_id, entity_type, entity_id, amount_cents, allocated_amount_cents")
        .in("movement_id", movementIds.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      for (const row of (data ?? []) as unknown as LinkRow[]) {
        const link: FinanceMovementLinkDto = {
          entityType: row.entity_type,
          entityId: row.entity_id,
          // Ligações antigas têm `allocated_amount_cents` = 0 (valor por omissão): usa o do documento.
          amountCents: Math.abs(row.allocated_amount_cents || row.amount_cents || 0),
        };
        result.set(row.movement_id, [...(result.get(row.movement_id) ?? []), link]);
      }
    }
    return result;
  }
}
