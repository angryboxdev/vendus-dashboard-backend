import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { LedgerPayableDto, PayableInvoiceSupportPort, PayableObligationDto } from "../../domain/ports/in/invoice-support.port.js";
import type { PayableInvoiceSupportStorePort } from "../../domain/ports/out/invoice-support-store.port.js";

/** Porta de entrada das leituras das Faturas (F6b-6: o dono da tabela lê). */
export class PayableInvoiceSupportUseCase implements PayableInvoiceSupportPort {
  constructor(private readonly store: PayableInvoiceSupportStorePort) {}

  listActivePayables(organizationId: OrganizationId): Promise<LedgerPayableDto[]> {
    return this.store.listActivePayables(organizationId);
  }

  findObligationCandidates(organizationId: OrganizationId, query: { amountCents: number | null; numberPrefixes: string[] }): Promise<PayableObligationDto[]> {
    return this.store.findObligationCandidates(organizationId, query);
  }
}
