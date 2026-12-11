import { MovementNotFoundError } from "../../domain/errors.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";
import type { BankMovementEntityLinkRepositoryPort } from "../../domain/ports/out/bank-movement-entity-link-repository.port.js";
import type { InvoiceMatchReadPort } from "../../domain/ports/out/invoice-match-read.port.js";
import type { InvoiceReconciliationWritePort } from "../../domain/ports/out/invoice-reconciliation-write.port.js";
import type { UnreconcileMovementCommand, UnreconcileMovementPort } from "../../domain/ports/in/bank-statement.ports.js";
import type { OccurrencePaymentPort } from "../../domain/ports/out/occurrence-payment.port.js";
import { invoiceCoverage } from "../../domain/services/invoice-coverage.service.js";

export class UnreconcileMovementUseCase implements UnreconcileMovementPort {
  constructor(
    private readonly movementRepo: BankMovementRepositoryPort,
    private readonly linkRepo: BankMovementEntityLinkRepositoryPort,
    private readonly invoiceRead: InvoiceMatchReadPort,
    private readonly invoiceReconciliationWrite: InvoiceReconciliationWritePort,
    /** Recorrências: a ocorrência paga por este movimento volta a «por pagar». */
    private readonly occurrencePayment?: OccurrencePaymentPort,
  ) {}

  async execute(command: UnreconcileMovementCommand): Promise<void> {
    const { organizationId, movementId } = command;
    const movement = await this.movementRepo.findById(organizationId, movementId);
    if (!movement) throw new MovementNotFoundError(movementId);

    // Snapshot current links before deleting
    const currentLinks = await this.linkRepo.findByMovementIds(organizationId, [movementId]);
    const affectedInvoiceIds = [...new Set(
      currentLinks.filter((l) => l.entityType === "invoice").map((l) => l.entityId),
    )];

    // Delete all entity links and reset the movement
    await this.linkRepo.deleteByMovementId(organizationId, movementId);
    await this.movementRepo.update(organizationId, movement.unreconcile());
    if (this.occurrencePayment && movement.matchedEntityType === "recurrence_occurrence" && movement.matchedEntityId) {
      await this.occurrencePayment.reopen(organizationId, { occurrenceId: movement.matchedEntityId, movementId: movement.id });
    }

    // Recompute reconciliation status for previously linked invoices
    if (affectedInvoiceIds.length > 0) {
      const [invoices, remainingLinks] = await Promise.all([
        this.invoiceRead.findByIds(organizationId, affectedInvoiceIds),
        this.linkRepo.findByEntityIds(organizationId, "invoice", affectedInvoiceIds),
      ]);

      const invoiceMap = new Map(invoices.map((i) => [i.id, i]));
      const allocByInvoice = new Map<string, number>();
      for (const l of remainingLinks) {
        allocByInvoice.set(l.entityId, (allocByInvoice.get(l.entityId) ?? 0) + l.allocatedAmountCents);
      }

      await Promise.all(
        affectedInvoiceIds.map(async (invoiceId) => {
          const totalAllocated = allocByInvoice.get(invoiceId) ?? 0;
          const inv = invoiceMap.get(invoiceId);
          if (!inv) return;

          const coverage = invoiceCoverage(totalAllocated, inv.totalWithVat);
          if (coverage === "none") {
            await this.invoiceReconciliationWrite.markUnreconciled(organizationId, invoiceId);
          } else if (coverage === "full") {
            await this.invoiceReconciliationWrite.markReconciled(organizationId, invoiceId, movement.bookingDate, movement.bankAccountId);
          } else {
            await this.invoiceReconciliationWrite.markPartiallyReconciled(organizationId, invoiceId);
          }
        }),
      );
    }
  }
}
