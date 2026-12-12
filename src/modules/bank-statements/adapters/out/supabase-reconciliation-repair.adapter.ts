import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceReconciliationStatus } from "../../domain/services/invoice-coverage.service.js";
import type { InvoiceCoverageRow, ReconciliationRepairPort } from "../../domain/ports/out/reconciliation-repair.port.js";
import type { SetInvoiceReconciliationStatusPort } from "../../../invoices/domain/ports/in/bank-payment.ports.js";
import type { InvoiceBankMatchReadPort } from "../../../invoices/domain/ports/in/bank-match-read.port.js";
import type { PayableBankMatchReadPort } from "../../../payable-entries/domain/ports/in/bank-match-read.port.js";

const PAGE = 1000;

/**
 * Ligações (tabela deste módulo) + faturas e contas a pagar pelas portas dos donos (F6b-4); a escrita
 * vai pela porta de entrada do módulo invoices (F6b-1: só o dono da tabela escreve).
 */
export class SupabaseReconciliationRepairAdapter implements ReconciliationRepairPort {
  constructor(
    private readonly scopedQuery: ScopedQueryFactory,
    private readonly status: SetInvoiceReconciliationStatusPort,
    private readonly invoiceRead: InvoiceBankMatchReadPort,
    private readonly payableRead: PayableBankMatchReadPort,
  ) {}

  async listInvoiceCoverage(organizationId: OrganizationId): Promise<InvoiceCoverageRow[]> {
    const links: Array<{ entity_type: string; entity_id: string; allocated_amount_cents: number }> = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.scopedQuery(organizationId).table("bank_movement_entity_links").select("entity_type, entity_id, allocated_amount_cents")
        .in("entity_type", ["invoice", "payable_entry"]).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      links.push(...((data ?? []) as unknown as typeof links));
      if ((data ?? []).length < PAGE) break;
    }
    const [invoices, entries] = await Promise.all([
      this.invoiceRead.listForReconciliationRepair(organizationId),
      this.payableRead.listInvoiceLinks(organizationId),
    ]);

    const invoiceOfEntry = new Map(entries.map((e) => [e.id, e.invoiceId]));
    const covered = new Map<string, number>();
    for (const l of links) {
      const invoiceId = l.entity_type === "invoice" ? l.entity_id : invoiceOfEntry.get(l.entity_id);
      if (invoiceId) covered.set(invoiceId, (covered.get(invoiceId) ?? 0) + Math.abs(l.allocated_amount_cents));
    }
    return invoices.map((i) => ({
      invoiceId: i.id,
      status: i.status,
      reconciliationStatus: i.reconciliationStatus,
      totalWithVatCents: i.totalWithVatCents,
      coveredCents: covered.get(i.id) ?? 0,
    }));
  }

  setReconciliationStatus(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatus): Promise<boolean> {
    return this.status.setIfCurrent(organizationId, invoiceId, from, to);
  }
}
