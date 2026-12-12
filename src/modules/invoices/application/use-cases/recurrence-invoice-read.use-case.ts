import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { RecurrenceInvoiceDto, RecurrenceInvoiceReadPort } from "../../domain/ports/in/recurrence-read.port.js";
import type { RecurrenceInvoiceStorePort } from "../../domain/ports/out/recurrence-invoice-store.port.js";

/** Porta de entrada das leituras das Recorrências (F6b-5: o dono da tabela lê). */
export class RecurrenceInvoiceReadUseCase implements RecurrenceInvoiceReadPort {
  constructor(private readonly store: RecurrenceInvoiceStorePort) {}

  findById(organizationId: OrganizationId, id: string): Promise<RecurrenceInvoiceDto | null> {
    return this.store.findById(organizationId, id);
  }

  findPaymentGroupMembers(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, RecurrenceInvoiceDto[]>> {
    return this.store.findPaymentGroupMembers(organizationId, invoiceIds);
  }

  findByPaymentGroup(organizationId: OrganizationId, paymentGroupId: string): Promise<RecurrenceInvoiceDto[]> {
    return this.store.findByPaymentGroup(organizationId, paymentGroupId);
  }
}
