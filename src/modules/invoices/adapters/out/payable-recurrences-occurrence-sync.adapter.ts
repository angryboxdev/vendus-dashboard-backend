import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { SyncOccurrencePaymentFromInvoicePort } from "../../../payable-recurrences/domain/ports/in/invoice-link.ports.js";
import type { OccurrenceSyncPort } from "../../domain/ports/out/occurrence-sync.port.js";

/** Delega na porta de entrada do módulo payable-recurrences (F6: já não escreve na tabela das ocorrências). */
export class PayableRecurrencesOccurrenceSyncAdapter implements OccurrenceSyncPort {
  constructor(private readonly sync: SyncOccurrencePaymentFromInvoicePort) {}

  markPaidByInvoiceId(organizationId: OrganizationId, invoiceId: string, paidAt: Date): Promise<void> {
    return this.sync.markPaidByInvoice(organizationId, invoiceId, paidAt);
  }

  reopenByInvoiceId(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.sync.reopenByInvoice(organizationId, invoiceId);
  }
}
