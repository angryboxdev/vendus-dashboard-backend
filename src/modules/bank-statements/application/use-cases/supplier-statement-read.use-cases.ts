import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { AccountStatementsCountPort, InvoicePaymentLinkDto, InvoicePaymentLinksPort } from "../../domain/ports/in/supplier-statement-read.ports.js";
import type { AccountStatementsCountStorePort, InvoicePaymentLinksStorePort } from "../../domain/ports/out/supplier-statement-store.ports.js";

/** Pagamentos das faturas pelo banco (F6b-8: o dono da tabela lê). */
export class InvoicePaymentLinksUseCase implements InvoicePaymentLinksPort {
  constructor(private readonly store: InvoicePaymentLinksStorePort) {}

  findByInvoiceIds(organizationId: OrganizationId, invoiceIds: string[]): Promise<InvoicePaymentLinkDto[]> {
    return this.store.findByInvoiceIds(organizationId, invoiceIds);
  }
}

/** Extratos de uma conta (F6b-8: o dono da tabela lê). */
export class AccountStatementsCountUseCase implements AccountStatementsCountPort {
  constructor(private readonly store: AccountStatementsCountStorePort) {}

  countForAccount(organizationId: OrganizationId, accountId: string): Promise<number> {
    return this.store.countForAccount(organizationId, accountId);
  }
}
