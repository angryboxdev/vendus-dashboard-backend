import type {
  SetInvoiceStatusPort,
  SetInvoiceStatusCommand,
  InvoiceDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { PayableEntryWritePort } from "../../domain/ports/out/payable-entry-write.port.js";
import type { OccurrenceSyncPort } from "../../domain/ports/out/occurrence-sync.port.js";
import { InvoiceNotFoundError, InvoicePaidByBankError, PaidStatusRequiresPaymentError } from "../../domain/errors.js";
import { toInvoiceDTO } from "./shared.js";

/**
 * Seletor de estado (ecrã antigo). Nunca marca «paga» — isso é só «Registar pagamento», com o meio (ADR-0047).
 * Sair de «paga» desfaz o pagamento registado à mão em todo o lado (conta a pagar e ocorrência ligadas);
 * um pagamento provado pelo banco desfaz-se na conciliação.
 */
export class SetInvoiceStatusUseCase implements SetInvoiceStatusPort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly payableWrite: PayableEntryWritePort,
    private readonly occurrenceSync?: OccurrenceSyncPort,
  ) {}

  async execute(command: SetInvoiceStatusCommand): Promise<InvoiceDTO> {
    if (command.status === "paid") throw new PaidStatusRequiresPaymentError();

    const existing = await this.invoiceRepo.findById(command.organizationId, command.id);
    if (!existing) throw new InvoiceNotFoundError(command.id);

    if (existing.status === "paid") {
      if (existing.hasBankCoverage) throw new InvoicePaidByBankError(existing.invoiceNumber);
      const reopened = existing.undoManualPayment();
      const updated = command.status === "cancelled" ? reopened.setStatus("cancelled") : command.status === reopened.status ? reopened : reopened.setStatus(command.status);
      await this.invoiceRepo.update(command.organizationId, updated);
      await this.payableWrite.reopenByInvoiceId(command.organizationId, updated.id);
      await this.occurrenceSync?.reopenByInvoiceId(command.organizationId, updated.id);
      if (command.status === "cancelled") await this.payableWrite.cancelByInvoiceId(command.organizationId, updated.id);
      return toInvoiceDTO(updated);
    }

    const updated = existing.setStatus(command.status);
    await this.invoiceRepo.update(command.organizationId, updated);
    if (command.status === "cancelled") await this.payableWrite.cancelByInvoiceId(command.organizationId, updated.id);
    return toInvoiceDTO(updated);
  }
}
