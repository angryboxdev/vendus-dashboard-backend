import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { TableName } from "../../../../infra/scoped-db/table-registry.js";
import type { OccurrenceFinanceDto } from "../../domain/ports/in/finance-read.port.js";
import type { OccurrenceFinanceStorePort } from "../../domain/ports/out/occurrence-finance-store.port.js";

const IN_CHUNK = 200;

/**
 * Ocorrências → contrato (só leitura) para o Fluxo de caixa / DRE. SQL vindo do módulo cash-flow (F6b-3), igual.
 */
export class SupabaseOccurrenceFinanceReadAdapter implements OccurrenceFinanceStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findByIds(organizationId: OrganizationId, ids: string[]): Promise<OccurrenceFinanceDto[]> {
    const occurrenceRows = await this.select<{ id: string; invoice_id: string | null; recurrence_id: string; period: string | null }>(
      organizationId, "recurring_occurrences", "id, invoice_id, recurrence_id, period", "id", ids,
    );
    const contractRows = await this.select<{ id: string; name: string | null; cost_center_id: string | null; cost_center_category_id: string | null }>(
      organizationId,
      "recurring_contracts",
      "id, name, cost_center_id, cost_center_category_id",
      "id",
      [...new Set(occurrenceRows.map((o) => o.recurrence_id))],
    );
    const contracts = new Map(contractRows.map((c) => [c.id, c]));
    return occurrenceRows.map((o) => {
      const c = contracts.get(o.recurrence_id);
      return {
        id: o.id,
        invoiceId: o.invoice_id,
        groupId: c?.cost_center_id ?? null,
        categoryId: c?.cost_center_category_id ?? null,
        period: o.period,
        label: c?.name ?? null,
        recurrenceId: o.recurrence_id,
      };
    });
  }

  private async select<T>(organizationId: OrganizationId, table: TableName, columns: string, column: string, ids: string[]): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table(table)
        .select(columns)
        .in(column, ids.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as unknown as T[]));
    }
    return out;
  }
}
