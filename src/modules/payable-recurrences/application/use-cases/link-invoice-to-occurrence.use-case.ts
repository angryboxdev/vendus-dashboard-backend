import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { InvoiceReadPort } from "../../domain/ports/out/invoice-read.port.js";
import type { OccurrenceInvoicePaymentPort } from "../../domain/ports/out/invoice-payment.port.js";
import type { LinkInvoiceToOccurrencePort, LinkInvoiceCommand, OccurrenceDTO } from "../../domain/ports/in/occurrence.ports.js";
import { OccurrenceNotFoundError, InvoiceAlreadyLinkedError } from "../../domain/errors.js";
import { toOccurrenceDTO } from "./shared.js";

export class LinkInvoiceToOccurrenceUseCase implements LinkInvoiceToOccurrencePort {
  constructor(
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
    private readonly invoiceRead: InvoiceReadPort,
    /** A fatura chega a uma ocorrência já paga: a fatura fica paga também (a fatura manda). */
    private readonly invoicePayment?: OccurrenceInvoicePaymentPort,
  ) {}

  async execute(command: LinkInvoiceCommand): Promise<OccurrenceDTO> {
    const occurrence = await this.occurrenceRepo.findById(command.organizationId, command.occurrenceId);
    if (!occurrence) throw new OccurrenceNotFoundError(command.occurrenceId);

    const invoice = await this.invoiceRead.findById(command.organizationId, command.invoiceId);
    if (!invoice) throw new Error(`Invoice "${command.invoiceId}" not found`);

    // Documento de pagamento com várias faturas (ex.: águas + resíduos): a ocorrência fica ligada a
    // esta fatura, mas conta o documento inteiro — um só pagamento, real = soma das faturas.
    const group = (await this.invoiceRead.findPaymentGroupMembers(command.organizationId, [invoice.id])).get(invoice.id) ?? [];
    const members = group.some((m) => m.id === invoice.id) ? group : [invoice];

    // Enforce 1:1 — nenhuma fatura do documento pode já estar noutra ocorrência
    for (const m of members) {
      const existing = await this.occurrenceRepo.findAll(command.organizationId, { invoiceId: m.id });
      if (existing.some((o) => o.id !== command.occurrenceId)) throw new InvoiceAlreadyLinkedError(m.id);
    }

    const realAmountCents = members.reduce((sum, m) => sum + m.totalWithVatCents, 0);
    const wasPaid = occurrence.status === "paid";
    let updated = occurrence.linkInvoice(invoice.id, realAmountCents);

    if (wasPaid) {
      await this.occurrenceRepo.update(command.organizationId, updated);
      // Paga antes de a fatura chegar (ex.: débito direto): a fatura fica paga na mesma data, a confirmar no
      // banco (numerário → fora do banco). Faturas do documento já pagas ficam como estão.
      if (this.invoicePayment && occurrence.paidAt) {
        for (const m of members.filter((x) => x.status !== "paid" && x.status !== "cancelled")) {
          await this.invoicePayment.payInvoice(command.organizationId, {
            invoiceId: m.id,
            paidAt: occurrence.paidAt.toISOString().slice(0, 10),
            channel: occurrence.paymentMethod === "cash" ? "off_bank" : "company_account",
            bankAccountId: occurrence.paymentBankAccountId,
            paymentMethod: occurrence.paymentMethod,
            paymentNotes: null,
          });
        }
      }
      return toOccurrenceDTO(updated);
    }

    // Se todas as faturas do documento já foram pagas, marcar a ocorrência como paga também
    if (members.every((m) => m.status === "paid" && m.paidAt)) {
      const lastPaidAt = members.map((m) => m.paidAt!).sort().at(-1)!;
      updated = updated.markPaid(new Date(lastPaidAt));
    }

    await this.occurrenceRepo.update(command.organizationId, updated);
    return toOccurrenceDTO(updated);
  }
}
