import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type {
  AccountBalance,
  CostCenterCatalog,
  ExpenseReferences,
  ExpenseSources,
  UnpaidInvoice,
} from "../../domain/entities/cash-flow.js";
import type { BankMovementReadPort, StoredBankCredit, StoredBankDebit } from "../../domain/ports/out/bank-movement-read.port.js";
import type { ExpenseSourceReadPort } from "../../domain/ports/out/expense-source-read.port.js";
import type { UnpaidInvoicesReadPort } from "../../domain/ports/out/unpaid-invoices-read.port.js";
import type { CategoryVatRatioReadPort } from "../../domain/ports/out/category-vat-ratio-read.port.js";
import type { CostCenterCatalogReadPort } from "../../domain/ports/out/cost-center-catalog-read.port.js";
import type { BankBalanceReadPort } from "../../domain/ports/out/bank-balance-read.port.js";
import { dayClosingBalance } from "../../domain/services/day-balance.js";
import type { BankMovementFinanceReadPort } from "../../../bank-statements/domain/ports/in/finance-read.port.js";
import type { InvoiceFinanceReadPort } from "../../../invoices/domain/ports/in/finance-read.ports.js";
import type { PayableFinanceReadPort } from "../../../payable-entries/domain/ports/in/finance-read.port.js";
import type { OccurrenceFinanceReadPort } from "../../../payable-recurrences/domain/ports/in/finance-read.port.js";
import type { ListAccountsForBalancesPort } from "../../../bank-accounts/domain/ports/in/finance-read.port.js";
import type { GetCostCenterCatalogPort } from "../../../financial-base/domain/ports/in/cost-center-catalog.port.js";

/**
 * F6b-3: o Fluxo de caixa e a DRE leem os dados dos outros módulos pelas portas de entrada dos donos
 * (ligadas em `server.ts`), nunca pelas tabelas. O SQL foi movido para cada módulo sem alterações.
 */

/** Movimentos e ligações — módulo bank-statements. */
export class BankStatementsMovementReadAdapter implements BankMovementReadPort {
  constructor(private readonly movements: BankMovementFinanceReadPort) {}

  listDebits(organizationId: OrganizationId, from: string, to: string): Promise<StoredBankDebit[]> {
    return this.movements.listDebits(organizationId, from, to);
  }

  listCredits(organizationId: OrganizationId, from: string, to: string): Promise<StoredBankCredit[]> {
    return this.movements.listCredits(organizationId, from, to);
  }
}

export interface ExpenseSourceOwners {
  invoices: InvoiceFinanceReadPort;
  movements: BankMovementFinanceReadPort;
  payables: PayableFinanceReadPort;
  occurrences: OccurrenceFinanceReadPort;
}

/** Categoria dos documentos conciliados e faturas por pagar — faturas, contas a pagar, recorrências e banco. */
export class OwnersExpenseSourceReadAdapter implements ExpenseSourceReadPort, UnpaidInvoicesReadPort {
  constructor(private readonly owners: ExpenseSourceOwners) {}

  /**
   * Por pagar, com competência no intervalo, pelo valor ainda não coberto por movimentos do banco (o que já
   * foi pago entra na DRE pelo próprio movimento). Não depende de `reconciliation_status`.
   */
  async unpaidInvoices(organizationId: OrganizationId, from: string, to: string): Promise<UnpaidInvoice[]> {
    const rows = await this.owners.invoices.unpaidInPeriod(organizationId, from, to);
    const ids = rows.map((r) => r.id);
    const [data, allocated] = await Promise.all([
      this.owners.invoices.categoryData(organizationId, ids),
      this.owners.movements.allocatedToInvoices(organizationId, ids),
    ]);
    return rows.flatMap((r) => {
      const d = data.get(r.id);
      const openCents = r.totalCents - (allocated.get(r.id) ?? 0);
      return d && openCents > 1 ? [{ id: r.id, totalCents: openCents, data: d }] : [];
    });
  }

  async load(organizationId: OrganizationId, refs: ExpenseReferences): Promise<ExpenseSources> {
    const [payableRows, occurrenceRows] = await Promise.all([
      this.owners.payables.findByIds(organizationId, refs.payableIds),
      this.owners.occurrences.findByIds(organizationId, refs.occurrenceIds),
    ]);
    const invoiceIds = new Set(refs.invoiceIds);
    for (const r of [...payableRows, ...occurrenceRows]) if (r.invoiceId) invoiceIds.add(r.invoiceId);

    return {
      invoices: await this.owners.invoices.categoryData(organizationId, [...invoiceIds]),
      payables: new Map(payableRows.map((p) => [p.id, { invoiceId: p.invoiceId, groupId: p.costCenterId }])),
      occurrences: new Map(
        occurrenceRows.map((o) => [
          o.id,
          { invoiceId: o.invoiceId, groupId: o.groupId, categoryId: o.categoryId, period: o.period, label: o.label, recurrenceId: o.recurrenceId },
        ]),
      ),
    };
  }
}

/** IVA médio das últimas faturas de cada categoria — módulo invoices. */
export class InvoicesCategoryVatRatioAdapter implements CategoryVatRatioReadPort {
  constructor(private readonly invoices: InvoiceFinanceReadPort) {}

  recentNetRatios(organizationId: OrganizationId, until: string, sample: number): Promise<Map<string, number>> {
    return this.invoices.recentNetRatios(organizationId, until, sample);
  }
}

/** Catálogo de centros de custo — módulo financial-base. */
export class FinancialBaseCostCenterCatalogAdapter implements CostCenterCatalogReadPort {
  constructor(private readonly catalog: GetCostCenterCatalogPort) {}

  load(organizationId: OrganizationId): Promise<CostCenterCatalog> {
    return this.catalog.execute(organizationId);
  }
}

/** Saldos das contas à ordem (cartões de crédito fora) pelo saldo dos extratos — bank-accounts + bank-statements. */
export class OwnersBankBalanceReadAdapter implements BankBalanceReadPort {
  constructor(
    private readonly accounts: ListAccountsForBalancesPort,
    private readonly movements: BankMovementFinanceReadPort,
  ) {}

  async balances(organizationId: OrganizationId, from: string, to: string): Promise<AccountBalance[]> {
    const rows = (await this.accounts.execute(organizationId)).filter((a) => a.type !== "credit_card");
    return Promise.all(
      rows.map(async (a) => ({
        accountId: a.id,
        bankName: a.bankName,
        accountName: a.nickname,
        openingCents: await this.closingOnOrBefore(organizationId, a.id, from, false),
        closingCents: await this.closingOnOrBefore(organizationId, a.id, to, true),
      })),
    );
  }

  /** Saldo no fim do último dia com movimentos antes de `date` (ou até `date`, inclusive). */
  private async closingOnOrBefore(organizationId: OrganizationId, accountId: string, date: string, inclusive: boolean): Promise<number | null> {
    const movements = await this.movements.lastDayMovements(organizationId, accountId, date, inclusive);
    return movements === null ? null : dayClosingBalance(movements);
  }
}
