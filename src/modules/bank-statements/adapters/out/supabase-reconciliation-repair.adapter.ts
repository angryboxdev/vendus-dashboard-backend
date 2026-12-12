import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceReconciliationStatus } from "../../domain/services/invoice-coverage.service.js";
import type { InvoiceCoverageRow, ReconciliationRepairPort } from "../../domain/ports/out/reconciliation-repair.port.js";
import type { SetInvoiceReconciliationStatusPort } from "../../../invoices/domain/ports/in/bank-payment.ports.js";

const PAGE = 1000;

/**
 * Leitura cross-module (tabelas `invoices` e `payable_entries`; passa a portas na F6b-3).
 * A escrita vai pela porta de entrada do módulo invoices (F6b-1: só o dono da tabela escreve).
 */
export class SupabaseReconciliationRepairAdapter implements ReconciliationRepairPort {
  constructor(
    private readonly scopedQuery: ScopedQueryFactory,
    private readonly status: SetInvoiceReconciliationStatusPort,
  ) {}

  async listInvoiceCoverage(organizationId: OrganizationId): Promise<InvoiceCoverageRow[]> {
    const db = () => this.scopedQuery(organizationId);
    const invoices: Array<{ id: string; status: string; reconciliation_status: string; total_with_vat: number }> = [];
    const links: Array<{ entity_type: string; entity_id: string; allocated_amount_cents: number }> = [];
    const entries: Array<{ id: string; invoice_id: string }> = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db().table("invoices").select("id, status, reconciliation_status, total_with_vat")
        .not("status", "in", "(cancelled,draft_ai)").order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      invoices.push(...((data ?? []) as unknown as typeof invoices));
      if ((data ?? []).length < PAGE) break;
    }
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db().table("bank_movement_entity_links").select("entity_type, entity_id, allocated_amount_cents")
        .in("entity_type", ["invoice", "payable_entry"]).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      links.push(...((data ?? []) as unknown as typeof links));
      if ((data ?? []).length < PAGE) break;
    }
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db().table("payable_entries").select("id, invoice_id")
        .not("invoice_id", "is", null).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      entries.push(...((data ?? []) as unknown as typeof entries));
      if ((data ?? []).length < PAGE) break;
    }

    const invoiceOfEntry = new Map(entries.map((e) => [e.id, e.invoice_id]));
    const covered = new Map<string, number>();
    for (const l of links) {
      const invoiceId = l.entity_type === "invoice" ? l.entity_id : invoiceOfEntry.get(l.entity_id);
      if (invoiceId) covered.set(invoiceId, (covered.get(invoiceId) ?? 0) + Math.abs(l.allocated_amount_cents));
    }
    return invoices.map((i) => ({
      invoiceId: i.id,
      status: i.status,
      reconciliationStatus: i.reconciliation_status,
      totalWithVatCents: i.total_with_vat,
      coveredCents: covered.get(i.id) ?? 0,
    }));
  }

  setReconciliationStatus(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatus): Promise<boolean> {
    return this.status.setIfCurrent(organizationId, invoiceId, from, to);
  }
}
