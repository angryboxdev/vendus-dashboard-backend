import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoicePayablesPort } from "../../domain/ports/in/invoice-payables.port.js";
import type { InvoicePayablesStorePort } from "../../domain/ports/out/invoice-payables-store.port.js";

/** A conta a pagar de cada fatura, pedida pelo módulo invoices (F6). As regras de cada operação vivem no adapter (SQL idempotente). */
export class InvoicePayablesUseCase implements InvoicePayablesPort {
  constructor(private readonly store: InvoicePayablesStorePort) {}

  createForInvoice(organizationId: OrganizationId, data: Parameters<InvoicePayablesPort["createForInvoice"]>[1]) {
    return this.store.createForInvoice(organizationId, data);
  }
  markPaidByInvoiceId(organizationId: OrganizationId, invoiceId: string, paidAt: Date) {
    return this.store.markPaidByInvoiceId(organizationId, invoiceId, paidAt);
  }
  reopenByInvoiceId(organizationId: OrganizationId, invoiceId: string) {
    return this.store.reopenByInvoiceId(organizationId, invoiceId);
  }
  cancelByInvoiceId(organizationId: OrganizationId, invoiceId: string) {
    return this.store.cancelByInvoiceId(organizationId, invoiceId);
  }
  renumberByInvoiceId(organizationId: OrganizationId, invoiceId: string, newInvoiceNumber: string) {
    return this.store.renumberByInvoiceId(organizationId, invoiceId, newInvoiceNumber);
  }
  activeStatusOf(organizationId: OrganizationId, invoiceId: string) {
    return this.store.activeStatusOf(organizationId, invoiceId);
  }
  syncOpenForInvoice(organizationId: OrganizationId, invoiceId: string, data: { amount: number; dueDate: Date | null }) {
    return this.store.syncOpenForInvoice(organizationId, invoiceId, data);
  }
  listDuplicateActive(organizationId: OrganizationId) {
    return this.store.listDuplicateActive(organizationId);
  }
}
