import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceAllocationRepositoryPort } from "../../domain/ports/out/invoice-allocation-repository.port.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import type { PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import { buildLedgerDocuments, civilDate, summarizePayables, type PayablesSummary, type PayablesSummaryFilter } from "../../domain/services/payables-summary.service.js";

/**
 * «Total a pagar | Em atraso» (F2 v1.2 §2.3), agregado no backend sobre o
 * razão: faturas lançadas (uma obrigação por documento — várias contas a
 * pagar da mesma fatura nunca somam duas vezes) e obrigações sem fatura (ex.:
 * recorrentes fiscais/contributivas). Independente da paginação e das abas.
 */
export class GetPayablesSummaryUseCase {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly lineRepo: Pick<InvoiceLineRepositoryPort, "findAll">,
    private readonly allocationRepo: Pick<InvoiceAllocationRepositoryPort, "findAll">,
    private readonly ledger: PayablesLedgerReadPort,
    private readonly organization: Pick<OrganizationIdentityReadPort, "getTimezone">,
  ) {}

  async execute(organizationId: OrganizationId, filter: PayablesSummaryFilter, now: Date = new Date()): Promise<PayablesSummary> {
    const [invoices, payables, allocated, lines, allocations, timezone] = await Promise.all([
      this.invoiceRepo.findAll(organizationId),
      this.ledger.listActivePayables(organizationId),
      this.ledger.allocatedByEntity(organizationId),
      filter.locationId ? this.lineRepo.findAll(organizationId) : Promise.resolve([]),
      filter.locationId ? this.allocationRepo.findAll(organizationId) : Promise.resolve([]),
      this.organization.getTimezone(organizationId),
    ]);

    const docs = buildLedgerDocuments({ invoices, payables, allocated, lines, allocations });
    return summarizePayables(docs, filter, civilDate(now, timezone));
  }
}
