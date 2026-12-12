import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { PayableBankMatchDto, PayableBankMatchReadPort } from "../../domain/ports/in/bank-match-read.port.js";
import type { PayableBankMatchStorePort } from "../../domain/ports/out/payable-bank-match-store.port.js";

/** Porta de entrada das leituras da conciliação bancária (F6b-4: o dono da tabela lê). */
export class PayableBankMatchReadUseCase implements PayableBankMatchReadPort {
  constructor(private readonly store: PayableBankMatchStorePort) {}

  findCandidates(organizationId: OrganizationId, opts: { amountCents: number; dateFrom: string; dateTo: string; toleranceCents?: number }): Promise<PayableBankMatchDto[]> {
    return this.store.findCandidates(organizationId, opts);
  }

  findByIds(organizationId: OrganizationId, ids: string[]): Promise<PayableBankMatchDto[]> {
    return this.store.findByIds(organizationId, ids);
  }

  listInvoiceLinks(organizationId: OrganizationId): Promise<{ id: string; invoiceId: string }[]> {
    return this.store.listInvoiceLinks(organizationId);
  }
}
