import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CostCenterCategoryReaderPort } from "../../domain/ports/out/cost-center-category-reader.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import type { PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import { buildConference, type ConferenceReport } from "../../domain/services/invoice-conference.service.js";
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
  ) {}

  async execute(organizationId: OrganizationId, now: Date = new Date()): Promise<{ report: ConferenceReport; categoryNames: Map<string, string> }> {
    const [invoices, payables, allocated, timezone] = await Promise.all([
      this.invoiceRepo.findAll(organizationId),
      this.ledger.listActivePayables(organizationId),
      this.ledger.allocatedByEntity(organizationId),
      this.organization.getTimezone(organizationId),
    ]);
    const report = buildConference(invoices, buildLedgerDocuments({ invoices, payables, allocated }), civilDate(now, timezone));
    const ids = [...new Set(invoices.map((i) => i.costCenterCategoryId).filter((x): x is string => !!x))];
    const found = ids.length ? await this.categories.findManyByIds(organizationId, ids) : [];
    return { report, categoryNames: new Map(found.map((c) => [c.id, c.name])) };
  }
}
