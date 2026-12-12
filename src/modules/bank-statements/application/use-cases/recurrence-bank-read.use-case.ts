import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { RecurrenceBankReadPort, RecurrenceLinkedMovementDto } from "../../domain/ports/in/recurrence-read.port.js";
import type { RecurrenceBankStorePort } from "../../domain/ports/out/recurrence-bank-store.port.js";

/** Porta de entrada das leituras das Recorrências (F6b-5: o dono das tabelas lê). */
export class RecurrenceBankReadUseCase implements RecurrenceBankReadPort {
  constructor(private readonly store: RecurrenceBankStorePort) {}

  movementsByOccurrence(organizationId: OrganizationId, occurrenceIds: string[]): Promise<Map<string, RecurrenceLinkedMovementDto[]>> {
    return this.store.movementsByOccurrence(organizationId, occurrenceIds);
  }

  allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>> {
    return this.store.allocatedToInvoices(organizationId, invoiceIds);
  }
}
