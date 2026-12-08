import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceLinesPendingPort } from "../../domain/ports/out/invoice-lines-pending.port.js";

/** `invoices.lines_pending` (migração 20261231140000). */
export class SupabaseInvoiceLinesPendingAdapter implements InvoiceLinesPendingPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  private async set(organizationId: OrganizationId, invoiceId: string, value: boolean): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoices").update({ lines_pending: value }).eq("id", invoiceId);
    if (error) throw new Error(error.message);
  }

  mark(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.set(organizationId, invoiceId, true);
  }

  clear(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.set(organizationId, invoiceId, false);
  }

  async listPending(organizationId: OrganizationId, limit: number): Promise<string[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id")
      .eq("lines_pending", true)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as { id: string }[]).map((r) => r.id);
  }
}
