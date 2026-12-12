import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceReconciliationWritePort } from "../../domain/ports/out/invoice-reconciliation-write.port.js";
import type {
  GroupedSettlementLinkInput,
  GroupedSettlementWritePort,
  GroupedSettlementWriteResult,
} from "../../domain/ports/out/grouped-settlement-write.port.js";
import type { InvoiceMatchReadPort } from "../../domain/ports/out/invoice-match-read.port.js";
import type { InvoicePaymentPort } from "../../domain/ports/out/invoice-payment.port.js";
import type { OccurrencePaymentPort } from "../../domain/ports/out/occurrence-payment.port.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";
import type { BankMovementEntityLinkRepositoryPort } from "../../domain/ports/out/bank-movement-entity-link-repository.port.js";
import { invoiceCoverage } from "../../domain/services/invoice-coverage.service.js";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Fatura conciliada por inteiro → paga em cadeia (conta a pagar e ocorrência ligadas); deixa de o estar
 * (conciliação anulada, extrato eliminado…) → o pagamento feito pela conciliação é desfeito.
 * Decora a escrita para cobrir todos os caminhos (conciliar, anular, eliminar extrato) sem os alterar.
 */
export class InvoicePaymentCascadeWrite implements InvoiceReconciliationWritePort {
  constructor(
    private readonly base: InvoiceReconciliationWritePort,
    private readonly invoiceRead: InvoiceMatchReadPort,
    private readonly payment: InvoicePaymentPort,
  ) {}

  async markReconciled(organizationId: OrganizationId, invoiceId: string, movementDate: Date, bankAccountId?: string | null): Promise<void> {
    const [before] = await this.invoiceRead.findByIds(organizationId, [invoiceId]);
    await this.base.markReconciled(organizationId, invoiceId, movementDate, bankAccountId);
    if (!before) return;
    // Faturas e notas de crédito: o pagamento é sempre feito pelo módulo invoices (ADR-0047).
    await this.payment.settle(organizationId, {
      invoiceId,
      paidAt: ymd(movementDate),
      bankAccountId: bankAccountId ?? null,
      paidByThisReconciliation: before?.status !== "paid",
    });
  }

  async markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    await this.base.markPartiallyReconciled(organizationId, invoiceId);
    await this.payment.reopen(organizationId, invoiceId);
  }

  async markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    // Primeiro desfaz o pagamento feito pelo banco; o estado de conciliação depende de a fatura ficar ou não paga.
    await this.payment.reopen(organizationId, invoiceId);
    await this.base.markUnreconciled(organizationId, invoiceId);
  }
}

/**
 * O mesmo para a liquidação agrupada (função SQL atómica, que desde a F6b-2 só grava ligações e o movimento):
 * para as faturas novas e as que o movimento já tinha, grava o estado de conciliação e o pagamento pelo
 * módulo invoices — as que ficam cobertas pagam em cadeia, as que deixam de o estar reabrem.
 */
export class GroupedSettlementPaymentCascadeWrite implements GroupedSettlementWritePort {
  constructor(
    private readonly base: GroupedSettlementWritePort,
    private readonly invoiceRead: InvoiceMatchReadPort,
    private readonly movementRepo: BankMovementRepositoryPort,
    private readonly linkRepo: BankMovementEntityLinkRepositoryPort,
    private readonly payment: InvoicePaymentPort,
    /**
     * Estado de conciliação de cada fatura afetada, pelo módulo invoices (F6b-2: a função SQL já não escreve
     * na tabela `invoices`; antes deixava as que ficavam sem movimento sempre «pendentes»).
     */
    private readonly reconciliationWrite: InvoiceReconciliationWritePort,
    /** O movimento pagava uma ocorrência e passa a liquidar faturas: a ocorrência reabre e a ligação sai. */
    private readonly occurrencePayment?: OccurrencePaymentPort,
  ) {}

  async confirm(organizationId: OrganizationId, movementId: string, links: GroupedSettlementLinkInput[]): Promise<GroupedSettlementWriteResult> {
    const previous = await this.linkRepo.findByMovementIds(organizationId, [movementId]);
    const previousOccurrence = (await this.movementRepo.findById(organizationId, movementId))?.associatedOccurrenceId ?? null;
    const ids = [...new Set([...links.map((l) => l.entityId), ...previous.filter((l) => l.entityType === "invoice").map((l) => l.entityId)])];
    const before = new Map((await this.invoiceRead.findByIds(organizationId, ids)).map((i) => [i.id, i]));

    const result = await this.base.confirm(organizationId, movementId, links);
    if (previousOccurrence) {
      // A função SQL limpa matched_entity_* mas só mexe nas ligações de fatura (ADR-0051).
      await this.linkRepo.replaceOccurrenceLinks(organizationId, movementId, []);
      await this.occurrencePayment?.reopen(organizationId, { occurrenceId: previousOccurrence, movementId });
    }

    // Cobertura pelas ligações reais (as mesmas regras de conciliar/anular um movimento), nunca pelo que a
    // função SQL deixou na fatura: funciona com a função antiga e com a da F6b-2.
    const movement = await this.movementRepo.findById(organizationId, movementId);
    const movementDate = movement?.bookingDate ?? new Date();
    const allocated = new Map<string, number>();
    for (const link of await this.linkRepo.findByEntityIds(organizationId, "invoice", ids)) {
      allocated.set(link.entityId, (allocated.get(link.entityId) ?? 0) + link.allocatedAmountCents);
    }
    for (const invoice of await this.invoiceRead.findByIds(organizationId, ids)) {
      const coverage = invoiceCoverage(allocated.get(invoice.id) ?? 0, invoice.totalWithVat);
      if (coverage === "full") {
        await this.reconciliationWrite.markReconciled(organizationId, invoice.id, movementDate, movement?.bankAccountId ?? null);
        // Faturas e notas de crédito: o pagamento é sempre feito pelo módulo invoices (ADR-0047).
        await this.payment.settle(organizationId, {
          invoiceId: invoice.id,
          paidAt: invoice.status === "paid" && invoice.paidAt ? invoice.paidAt : ymd(movementDate),
          bankAccountId: movement?.bankAccountId ?? null,
          paidByThisReconciliation: before.get(invoice.id)?.status !== "paid",
        });
      } else if (coverage === "partial") {
        await this.reconciliationWrite.markPartiallyReconciled(organizationId, invoice.id);
        await this.payment.reopen(organizationId, invoice.id);
      } else {
        // Sem nenhum movimento: desfaz o pagamento do banco e só depois decide entre «sem banco» e «a confirmar».
        await this.payment.reopen(organizationId, invoice.id);
        await this.reconciliationWrite.markUnreconciled(organizationId, invoice.id);
      }
    }
    return result;
  }
}
