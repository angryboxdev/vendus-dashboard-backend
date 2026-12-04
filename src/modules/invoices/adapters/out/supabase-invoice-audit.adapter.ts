import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceAuditEntry, InvoiceAuditPort, InvoiceAuditRecord } from "../../domain/ports/out/invoice-audit.port.js";

/** Tabela `invoice_audit_logs` (migração 20261030160000) — só insert. */
export class SupabaseInvoiceAuditAdapter implements InvoiceAuditPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async record(organizationId: OrganizationId, e: InvoiceAuditEntry): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoice_audit_logs").insert({
      invoice_id: e.invoiceId,
      action: e.action,
      actor: e.actor,
      origin: e.origin,
      reason: e.reason,
      before: e.before,
      after: e.after,
    });
    if (error) throw new Error(error.message);
  }

  async listForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceAuditRecord[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoice_audit_logs")
      .select("invoice_id, action, actor, origin, reason, before, after, created_at")
      .eq("invoice_id", invoiceId)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    type Row = { invoice_id: string; action: InvoiceAuditEntry["action"]; actor: string; origin: InvoiceAuditEntry["origin"]; reason: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string };
    return ((data ?? []) as unknown as Row[]).map((r) => ({ invoiceId: r.invoice_id, action: r.action, actor: r.actor, origin: r.origin, reason: r.reason, before: r.before, after: r.after, at: new Date(r.created_at).toISOString() }));
  }
}
