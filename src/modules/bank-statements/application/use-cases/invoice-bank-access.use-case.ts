import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceBankAccessPort, InvoiceBankLinkDto } from "../../domain/ports/in/invoice-bank-access.port.js";
import type { InvoiceBankAccessStorePort } from "../../domain/ports/out/invoice-bank-access-store.port.js";

/** Porta de entrada do banco para as Faturas (F6b-6: o dono das tabelas lê e escreve). */
export class InvoiceBankAccessUseCase implements InvoiceBankAccessPort {
  constructor(private readonly store: InvoiceBankAccessStorePort) {}

  listLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLinkDto[]> {
    return this.store.listLinksForInvoice(organizationId, invoiceId);
  }

  removeLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.store.removeLinksForInvoice(organizationId, invoiceId);
  }

  renumberLinksForInvoice(organizationId: OrganizationId, invoiceId: string, newLabel: string): Promise<void> {
    return this.store.renumberLinksForInvoice(organizationId, invoiceId, newLabel);
  }

  allocatedByEntity(organizationId: OrganizationId): Promise<{ invoice: Map<string, number>; payable: Map<string, number> }> {
    return this.store.allocatedByEntity(organizationId);
  }
}
