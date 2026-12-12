import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceCategoryDataDto, InvoiceFinanceReadPort } from "../../domain/ports/in/finance-read.ports.js";
import type { InvoiceFinanceStorePort } from "../../domain/ports/out/invoice-finance-store.port.js";

/** Porta de entrada das leituras do Fluxo de caixa / DRE (F6b-3: o dono das tabelas lê). */
export class InvoiceFinanceReadUseCase implements InvoiceFinanceReadPort {
  constructor(private readonly store: InvoiceFinanceStorePort) {}

  categoryData(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, InvoiceCategoryDataDto>> {
    return this.store.categoryData(organizationId, invoiceIds);
  }

  unpaidInPeriod(organizationId: OrganizationId, from: string, to: string): Promise<{ id: string; totalCents: number }[]> {
    return this.store.unpaidInPeriod(organizationId, from, to);
  }

  recentNetRatios(organizationId: OrganizationId, until: string, sample: number): Promise<Map<string, number>> {
    return this.store.recentNetRatios(organizationId, until, sample);
  }
}
