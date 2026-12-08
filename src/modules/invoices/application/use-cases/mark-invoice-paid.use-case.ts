import type {
  MarkInvoicePaidPort,
  MarkInvoicePaidCommand,
  InvoiceDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { PayableEntryWritePort } from "../../domain/ports/out/payable-entry-write.port.js";
import type { OccurrenceSyncPort } from "../../domain/ports/out/occurrence-sync.port.js";
import type { PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import type { InvoiceAuditPort } from "../../domain/ports/out/invoice-audit.port.js";
import { InvalidManualPaymentError, InvoiceNotFoundError } from "../../domain/errors.js";
import { toInvoiceDTO } from "./shared.js";

const CHANNELS = new Set(["company_account", "off_bank"]);

/**
 * Registar um pagamento à mão. Sem `amountCents` (ou com valor ≥ ao que falta) a fatura fica paga —
 * o comportamento de sempre, agora com o meio (`channel`). Com valor menor (fase 1, ADR-0047) é um
 * pagamento PARCIAL: soma-se aos anteriores e a fatura continua por pagar (estado «Paga parcialmente»).
 * «O que falta» = total − o que o banco já cobriu (alocações) − pagamentos parciais anteriores.
 */
export class MarkInvoicePaidUseCase implements MarkInvoicePaidPort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly payableWrite: PayableEntryWritePort,
    private readonly occurrenceSync: OccurrenceSyncPort,
    private readonly ledger?: Pick<PayablesLedgerReadPort, "allocatedByEntity">,
    /** Fase 2: cada pagamento à mão fica no histórico. */
    private readonly audit?: Pick<InvoiceAuditPort, "record">,
  ) {}

  private async recordPayment(command: MarkInvoicePaidCommand, invoiceId: string, details: { amountCents: number | null; partial: boolean; paidAt: string; channel: string | null }) {
    if (!this.audit) return;
    await this.audit.record(command.organizationId, { invoiceId, action: "payment", actor: command.actor ?? "sistema", origin: "manual", reason: null, before: null, after: details });
  }

  async execute(command: MarkInvoicePaidCommand): Promise<InvoiceDTO> {
    if (command.channel !== undefined && !CHANNELS.has(command.channel)) throw new InvalidManualPaymentError("Meio de pagamento inválido.");
    if (command.amountCents !== undefined && (!Number.isInteger(command.amountCents) || command.amountCents <= 0)) {
      throw new InvalidManualPaymentError("O valor pago tem de ser positivo (em cêntimos).");
    }

    const existing = await this.invoiceRepo.findById(command.organizationId, command.id);
    if (!existing) throw new InvoiceNotFoundError(command.id);

    const paidAt = command.paidAt ? new Date(command.paidAt) : new Date();

    if (command.amountCents !== undefined && existing.status !== "paid") {
      const byBank = this.ledger ? Math.abs((await this.ledger.allocatedByEntity(command.organizationId)).invoice.get(existing.id) ?? 0) : 0;
      const remaining = Math.max(0, Math.abs(existing.totalWithVat) - byBank - (existing.manualPaidCents ?? 0));
      if (command.amountCents < remaining) {
        const partial = existing.recordPartialPayment(paidAt, command.amountCents, command.channel ?? "company_account", command.bankAccountId, command.paymentMethod, command.paymentNotes);
        await this.invoiceRepo.update(command.organizationId, partial);
        await this.recordPayment(command, partial.id, { amountCents: command.amountCents, partial: true, paidAt: paidAt.toISOString().slice(0, 10), channel: partial.paymentChannel });
        return toInvoiceDTO(partial);
      }
    }

    const updated = existing.markPaid(paidAt, command.bankAccountId, command.paymentMethod, command.paymentNotes, command.channel);
    await this.invoiceRepo.update(command.organizationId, updated);

    // Sincronizar conta a pagar ligada, se existir
    await this.payableWrite.markPaidByInvoiceId(command.organizationId, updated.id, paidAt);

    // Sincronizar ocorrência recorrente vinculada, se existir
    await this.occurrenceSync.markPaidByInvoiceId(command.organizationId, updated.id, paidAt);

    await this.recordPayment(command, updated.id, { amountCents: command.amountCents ?? null, partial: false, paidAt: paidAt.toISOString().slice(0, 10), channel: updated.paymentChannel });

    return toInvoiceDTO(updated);
  }
}
