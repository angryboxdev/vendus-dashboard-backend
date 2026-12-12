import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceBankMatchDto, InvoiceBankMatchReadPort, InvoiceRepairRowDto } from "../../domain/ports/in/bank-match-read.port.js";
import type { InvoiceBankMatchStorePort } from "../../domain/ports/out/invoice-bank-match-store.port.js";

/** Porta de entrada das leituras da conciliação bancária (F6b-4: o dono da tabela lê). */
export class InvoiceBankMatchReadUseCase implements InvoiceBankMatchReadPort {
  constructor(private readonly store: InvoiceBankMatchStorePort) {}

  findCandidates(organizationId: OrganizationId, opts: { amountCents: number; dateFrom: string; dateTo: string; toleranceCents?: number }): Promise<InvoiceBankMatchDto[]> {
    return this.store.findCandidates(organizationId, opts);
  }

  findByIds(organizationId: OrganizationId, ids: string[]): Promise<InvoiceBankMatchDto[]> {
    return this.store.findByIds(organizationId, ids);
  }

  findPaymentGroupDocuments(organizationId: OrganizationId, opts: { currency: string; dateFrom: string; dateTo: string }): Promise<InvoiceBankMatchDto[]> {
    return this.store.findPaymentGroupDocuments(organizationId, opts);
  }

  findBySupplier(organizationId: OrganizationId, opts: { supplierId: string; currency: string; maxDate: string }): Promise<InvoiceBankMatchDto[]> {
    return this.store.findBySupplier(organizationId, opts);
  }

  findAwaitingBankConfirmation(organizationId: OrganizationId, paidFrom: string): Promise<InvoiceBankMatchDto[]> {
    return this.store.findAwaitingBankConfirmation(organizationId, paidFrom);
  }

  listForReconciliationRepair(organizationId: OrganizationId): Promise<InvoiceRepairRowDto[]> {
    return this.store.listForReconciliationRepair(organizationId);
  }
}
