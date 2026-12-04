import type { InvoiceAllocation } from "../../domain/entities/invoice-allocation.js";
import type { InvoiceAllocationRepositoryPort } from "../../domain/ports/out/invoice-allocation-repository.port.js";
import type {
  ListInvoicesPort,
  ListInvoicesFilter,
  InvoiceDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort, InvoiceFilter } from "../../domain/ports/out/invoice-repository.port.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { InvoiceLine } from "../../domain/entities/invoice-line.js";
import type { CostCenterCategoryReaderPort, CategoryLookup } from "../../domain/ports/out/cost-center-category-reader.port.js";
import { findDuplicateInvoiceIds, findPossibleDuplicateInvoiceIds } from "../../domain/utils/duplicate-detection.js";
import { toInvoiceDTO } from "./shared.js";
import type { PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import type { PaymentStateDTO } from "../../domain/ports/in/invoice.ports.js";
import { buildLedgerDocuments, civilDate } from "../../domain/services/payables-summary.service.js";
import { invoicePaymentState, PAYMENT_STATE_LABEL } from "../../domain/services/payment-state.service.js";
import type { Invoice } from "../../domain/entities/invoice.js";
import type { OrganizationId } from "../../../../kernel/organization-id.js";

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export class ListInvoicesUseCase implements ListInvoicesPort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly categoryReader: CostCenterCategoryReaderPort,
    private readonly allocationRepo?: Pick<InvoiceAllocationRepositoryPort, "findAll">,
    private readonly lineRepo?: Pick<InvoiceLineRepositoryPort, "findByInvoiceIds">,
    /** Fase 1 (ADR-0047): com o razão, cada fatura traz o estado de pagamento derivado. */
    private readonly paymentStateDeps?: { ledger: PayablesLedgerReadPort; organization: Pick<OrganizationIdentityReadPort, "getTimezone"> },
  ) {}

  /** Estado de pagamento de cada fatura listada (a mesma construção do razão do resumo «Total a pagar»). */
  private async paymentStates(organizationId: OrganizationId, invoices: Invoice[]): Promise<Map<string, PaymentStateDTO>> {
    const out = new Map<string, PaymentStateDTO>();
    if (!this.paymentStateDeps || invoices.length === 0) return out;
    const { ledger, organization } = this.paymentStateDeps;
    const [payables, allocated, timezone] = await Promise.all([
      ledger.listActivePayables(organizationId),
      ledger.allocatedByEntity(organizationId),
      organization.getTimezone(organizationId),
    ]);
    const today = civilDate(new Date(), timezone);
    const byId = new Map(invoices.map((i) => [i.id, i]));
    for (const d of buildLedgerDocuments({ invoices, payables, allocated })) {
      const inv = d.kind === "invoice" ? byId.get(d.id) : undefined;
      if (!inv || d.documentType === "credit_note") continue;
      const state = invoicePaymentState(inv, d, today);
      out.set(inv.id, { ...state, label: PAYMENT_STATE_LABEL[state.kind] });
    }
    return out;
  }

  async execute(organizationId: OrganizationId, filter?: ListInvoicesFilter): Promise<InvoiceDTO[]> {
    // "overdue" nunca fica persistido no status guardado — nada no sistema
    // transita uma fatura para este estado automaticamente (mesmo cálculo já
    // usado em GetInvoiceAlertsUseCase: não paga/cancelada/rascunho E com
    // vencimento já passado). Reenviar "overdue" como igualdade literal ao
    // repositório devolveria sempre lista vazia — por isso é sempre um
    // filtro derivado, aplicado em memória depois de carregar os restantes.
    const isOverdueFilter = filter?.status === "overdue";

    const repoFilter: InvoiceFilter = {};
    if (filter?.supplierId) repoFilter.supplierId = filter.supplierId;
    if (filter?.costCenterId) repoFilter.costCenterId = filter.costCenterId;
    if (filter?.status && !isOverdueFilter) repoFilter.status = filter.status;
    if (filter?.reconciliationStatus) repoFilter.reconciliationStatus = filter.reconciliationStatus;
    if (filter?.from) repoFilter.from = new Date(filter.from);
    if (filter?.to) repoFilter.to = new Date(filter.to);
    if (filter?.search) repoFilter.search = filter.search;
    if (filter?.documentType) repoFilter.documentType = filter.documentType;

    let invoices = await this.invoiceRepo.findAll(organizationId, repoFilter);
    if (isOverdueFilter) {
      const today = startOfDay(new Date());
      invoices = invoices.filter(
        (inv) =>
          inv.status !== "paid" &&
          inv.status !== "cancelled" &&
          inv.status !== "draft_ai" &&
          inv.dueDate != null &&
          startOfDay(inv.dueDate) < today,
      );
    }

    // «Por valores» (F2): a classificação vem das repartições.
    const allocationsByInvoice = new Map<string, InvoiceAllocation[]>();
    if (this.allocationRepo && invoices.some((inv) => inv.lineDetailMode === "by_values")) {
      for (const a of await this.allocationRepo.findAll(organizationId)) {
        allocationsByInvoice.set(a.invoiceId, [...(allocationsByInvoice.get(a.invoiceId) ?? []), a]);
      }
    }
    // «Por artigo»: a classificação vem das linhas (igual ao detalhe) — sem elas, a lista caía na
    // categoria do cabeçalho, que nestas faturas fica vazia, e mostrava «Classificação pendente».
    const linesByInvoice = new Map<string, InvoiceLine[]>();
    const detailedIds = invoices.filter((inv) => inv.lineDetailMode === "detailed").map((inv) => inv.id);
    if (this.lineRepo && detailedIds.length > 0) {
      for (const l of await this.lineRepo.findByInvoiceIds(organizationId, detailedIds)) {
        linesByInvoice.set(l.invoiceId, [...(linesByInvoice.get(l.invoiceId) ?? []), l]);
      }
    }
    const categoryIds = [...new Set([
      ...invoices.map((inv) => inv.costCenterCategoryId).filter((id): id is string => id != null),
      ...[...allocationsByInvoice.values()].flat().map((a) => a.costCenterCategoryId),
      ...[...linesByInvoice.values()].flat().map((l) => l.costCenterCategoryId).filter((id): id is string => id != null),
    ])];
    const lookups: CategoryLookup[] = categoryIds.length > 0
      ? await this.categoryReader.findManyByIds(organizationId, categoryIds)
      : [];
    const categoryMap = new Map(lookups.map((l) => [l.id, l]));

    // Calculado sobre a própria lista devolvida (não persistido) — ver
    // findDuplicateInvoiceIds. Quando a listagem é filtrada (ex: por status),
    // só deteta duplicados dentro do subconjunto filtrado.
    const duplicateIds = findDuplicateInvoiceIds(invoices);
    const possibleDuplicateIds = findPossibleDuplicateInvoiceIds(invoices);
    const states = await this.paymentStates(organizationId, invoices);

    return invoices.map((inv) => ({
      ...toInvoiceDTO(inv, linesByInvoice.get(inv.id), categoryMap, duplicateIds.has(inv.id), inv.lineDetailMode === "by_values" ? (allocationsByInvoice.get(inv.id) ?? []) : undefined),
      isPossibleDuplicate: possibleDuplicateIds.has(inv.id),
      ...(states.has(inv.id) && { paymentState: states.get(inv.id)! }),
    }));
  }
}
