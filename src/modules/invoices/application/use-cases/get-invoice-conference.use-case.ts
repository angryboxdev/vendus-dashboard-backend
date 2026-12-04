import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CostCenterCategoryReaderPort } from "../../domain/ports/out/cost-center-category-reader.port.js";
import type { InvoiceAllocationRepositoryPort } from "../../domain/ports/out/invoice-allocation-repository.port.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import type { PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import { buildConference, NO_CATEGORY, type ConferenceReport } from "../../domain/services/invoice-conference.service.js";
import { buildLedgerDocuments, civilDate } from "../../domain/services/payables-summary.service.js";

/**
 * Conferência «página atual × novo Financeiro» de uma organização (fase 0 do plano
 * `.scratch/faturas-v2-principal/spec.md`). Só leitura: as mesmas portas que o resumo «Total a
 * pagar» da página atual usa, e a mesma construção do razão.
 */
export class GetInvoiceConferenceUseCase {
  constructor(
    private readonly invoiceRepo: Pick<InvoiceRepositoryPort, "findAll">,
    private readonly ledger: PayablesLedgerReadPort,
    private readonly organization: Pick<OrganizationIdentityReadPort, "getTimezone">,
    private readonly categories: Pick<CostCenterCategoryReaderPort, "findManyByIds">,
    private readonly lineRepo: Pick<InvoiceLineRepositoryPort, "findAll">,
    private readonly allocationRepo: Pick<InvoiceAllocationRepositoryPort, "findAll">,
  ) {}

  async execute(organizationId: OrganizationId, now: Date = new Date()): Promise<{ report: ConferenceReport; categoryNames: Map<string, string> }> {
    const [invoices, payables, allocated, timezone, lines, allocations] = await Promise.all([
      this.invoiceRepo.findAll(organizationId),
      this.ledger.listActivePayables(organizationId),
      this.ledger.allocatedByEntity(organizationId),
      this.organization.getTimezone(organizationId),
      this.lineRepo.findAll(organizationId),
      this.allocationRepo.findAll(organizationId),
    ]);
    const report = buildConference(invoices, buildLedgerDocuments({ invoices, payables, allocated }), civilDate(now, timezone), { lines, allocations });
    const ids = [...new Set(report.months.flatMap((m) => Object.keys(m.byCategory)))].filter((id) => id !== NO_CATEGORY);
    const found = ids.length ? await this.categories.findManyByIds(organizationId, ids) : [];
    return { report, categoryNames: new Map(found.map((c) => [c.id, c.name])) };
  }
}
