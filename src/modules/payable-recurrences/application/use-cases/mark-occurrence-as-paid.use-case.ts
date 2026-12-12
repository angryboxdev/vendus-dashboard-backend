import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { InvoiceReadPort } from "../../domain/ports/out/invoice-read.port.js";
import type { OccurrenceInvoicePaymentPort } from "../../domain/ports/out/invoice-payment.port.js";
import type {
  MarkOccurrenceAsPaidPort,
  MarkOccurrenceAsPaidCommand,
  OccurrenceDTO,
} from "../../domain/ports/in/occurrence.ports.js";
import type { OccurrencePaymentMethod } from "../../domain/entities/recurrence-occurrence.js";
import { OccurrenceNotFoundError } from "../../domain/errors.js";
import { toOccurrenceDTO } from "./shared.js";

/** Meios sem extrato bancário: o pagamento é final («paga fora do banco»). */
const OFF_BANK_METHODS = new Set<OccurrencePaymentMethod>(["cash"]);

/**
 * Marcar uma ocorrência como paga. Com fatura associada ainda por pagar, quem paga é a fatura (pela porta
 * das faturas) e a ocorrência acompanha — antes a ocorrência ficava paga e a fatura por pagar.
 */
export class MarkOccurrenceAsPaidUseCase implements MarkOccurrenceAsPaidPort {
  constructor(
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
    private readonly invoiceRead?: Pick<InvoiceReadPort, "findById">,
    private readonly invoicePayment?: OccurrenceInvoicePaymentPort,
  ) {}

  async execute(command: MarkOccurrenceAsPaidCommand): Promise<OccurrenceDTO> {
    const occurrence = await this.occurrenceRepo.findById(command.organizationId, command.occurrenceId);
    if (!occurrence) throw new OccurrenceNotFoundError(command.occurrenceId);

    const paidAt = command.paidAt ? new Date(command.paidAt) : new Date();
    const method = (command.paymentMethod as OccurrencePaymentMethod) ?? null;

    if (occurrence.invoiceId && this.invoiceRead && this.invoicePayment) {
      const invoice = await this.invoiceRead.findById(command.organizationId, occurrence.invoiceId);
      if (invoice && invoice.status !== "paid" && invoice.status !== "cancelled") {
        await this.invoicePayment.payInvoice(command.organizationId, {
          invoiceId: invoice.id,
          paidAt: paidAt.toISOString().slice(0, 10),
          channel: method && OFF_BANK_METHODS.has(method) ? "off_bank" : "company_account",
          bankAccountId: command.paymentBankAccountId ?? null,
          paymentMethod: method,
          paymentNotes: command.paymentNotes ?? null,
        });
        const after = await this.occurrenceRepo.findById(command.organizationId, command.occurrenceId);
        if (after && after.status === "paid") return toOccurrenceDTO(after);
      }
    }

    const paid = occurrence.markPaid(paidAt, method, command.paymentBankAccountId ?? null, command.paymentNotes ?? null);
    await this.occurrenceRepo.update(command.organizationId, paid);
    return toOccurrenceDTO(paid);
  }
}
