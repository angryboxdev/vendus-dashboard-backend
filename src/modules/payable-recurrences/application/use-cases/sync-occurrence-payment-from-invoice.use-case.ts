import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { OccurrenceStatus } from "../../domain/entities/recurrence-occurrence.js";
import type { SyncOccurrencePaymentFromInvoicePort } from "../../domain/ports/in/invoice-link.ports.js";
import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";

const PAYABLE: OccurrenceStatus[] = ["forecast", "awaiting_invoice", "invoice_linked"];

/**
 * A fatura manda (D6): as ocorrências com esta fatura acompanham o pagamento dela. Mesmas regras que a
 * escrita direta que substitui (só as em aberto ficam pagas; só as pagas reabrem), agora pela entidade.
 */
export class SyncOccurrencePaymentFromInvoiceUseCase implements SyncOccurrencePaymentFromInvoicePort {
  constructor(private readonly occurrenceRepo: OccurrenceRepositoryPort) {}

  async markPaidByInvoice(organizationId: OrganizationId, invoiceId: string, paidAt: Date): Promise<void> {
    const linked = await this.occurrenceRepo.findAll(organizationId, { invoiceId });
    for (const o of linked) {
      if (o.invoiceId !== invoiceId || !PAYABLE.includes(o.status)) continue;
      await this.occurrenceRepo.update(organizationId, o.markPaid(paidAt));
    }
  }

  async reopenByInvoice(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    const linked = await this.occurrenceRepo.findAll(organizationId, { invoiceId });
    for (const o of linked) {
      if (o.invoiceId !== invoiceId || o.status !== "paid") continue;
      await this.occurrenceRepo.update(organizationId, o.reopenPayment());
    }
  }
}
