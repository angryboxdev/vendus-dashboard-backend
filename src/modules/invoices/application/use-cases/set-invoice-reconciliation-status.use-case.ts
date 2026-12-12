import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceReconciliationStatusValue, SetInvoiceReconciliationStatusPort } from "../../domain/ports/in/bank-payment.ports.js";
import type { InvoiceReconciliationStatusStorePort } from "../../domain/ports/out/invoice-reconciliation-status-store.port.js";

/** Porta de entrada para o bank-statements gravar o estado de conciliação (F6b: o dono da tabela escreve). */
export class SetInvoiceReconciliationStatusUseCase implements SetInvoiceReconciliationStatusPort {
  constructor(private readonly store: InvoiceReconciliationStatusStorePort) {}

  markReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.store.markReconciled(organizationId, invoiceId);
  }

  markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.store.markPartiallyReconciled(organizationId, invoiceId);
  }

  markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.store.markUnreconciled(organizationId, invoiceId);
  }

  setIfCurrent(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatusValue): Promise<boolean> {
    return this.store.setIfCurrent(organizationId, invoiceId, from, to);
  }
}
