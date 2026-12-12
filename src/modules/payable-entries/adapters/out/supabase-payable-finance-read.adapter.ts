import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { PayableFinanceDto } from "../../domain/ports/in/finance-read.port.js";
import type { PayableFinanceStorePort } from "../../domain/ports/out/payable-finance-store.port.js";

const IN_CHUNK = 200;

/** `payable_entries` (só leitura) para o Fluxo de caixa / DRE. SQL vindo do módulo cash-flow (F6b-3), igual. */
export class SupabasePayableFinanceReadAdapter implements PayableFinanceStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findByIds(organizationId: OrganizationId, ids: string[]): Promise<PayableFinanceDto[]> {
    const out: PayableFinanceDto[] = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("payable_entries")
        .select("id, invoice_id, cost_center_id")
        .in("id", ids.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      for (const r of (data ?? []) as unknown as { id: string; invoice_id: string | null; cost_center_id: string | null }[]) {
        out.push({ id: r.id, invoiceId: r.invoice_id, costCenterId: r.cost_center_id });
      }
    }
    return out;
  }
}
