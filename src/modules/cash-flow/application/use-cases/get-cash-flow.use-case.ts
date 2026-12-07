import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CashFlowPeriod, CashFlowReport } from "../../domain/entities/cash-flow.js";
import type { StatementCoverageReadPort } from "../../domain/ports/out/statement-coverage-read.port.js";
import { expectedCoverageWindow, summarizeCoverage } from "../../domain/services/statement-coverage.service.js";
import type { GetCashFlowParams, GetCashFlowPort } from "../../domain/ports/in/get-cash-flow.port.js";
import type { BankMovementReadPort } from "../../domain/ports/out/bank-movement-read.port.js";
import type { CostCenterCatalogReadPort } from "../../domain/ports/out/cost-center-catalog-read.port.js";
import type { ExpenseSourceReadPort } from "../../domain/ports/out/expense-source-read.port.js";
import type { MovementKindPort } from "../../domain/ports/out/movement-kind.port.js";
import { cashFlowPeriod } from "../../domain/services/cash-flow-period.js";
import { buildCashFlowReport, type CashFlowWindowData } from "../../domain/services/cash-flow-report.service.js";
import { collectExpenseReferences } from "../../domain/services/expense-categorizer.service.js";

export class GetCashFlowUseCase implements GetCashFlowPort {
  constructor(
    private readonly bankMovements: BankMovementReadPort,
    private readonly expenseSources: ExpenseSourceReadPort,
    private readonly catalog: CostCenterCatalogReadPort,
    private readonly movementKind: MovementKindPort,
    /** Hoje, YYYY-MM-DD (injetado para os testes). */
    private readonly today: () => string = () => new Date().toISOString().slice(0, 10),
    /** Cobertura dos extratos (módulo bank-statements); sem ela, `coverage: null`. */
    private readonly statementCoverage: StatementCoverageReadPort | null = null,
  ) {}

  async execute({ organizationId, year, month }: GetCashFlowParams): Promise<CashFlowReport> {
    const today = this.today();
    const period = cashFlowPeriod(year, month, today);

    const [catalog, current, previous, coverage] = await Promise.all([
      this.catalog.load(organizationId),
      this.window(organizationId, period.from, period.to),
      this.window(organizationId, period.previous.from, period.previous.to),
      this.coverage(organizationId, period, today),
    ]);
    const sources = await this.expenseSources.load(
      organizationId,
      collectExpenseReferences([...current.debits, ...previous.debits]),
    );

    return { ...buildCashFlowReport({ period, current, previous, sources, catalog }), coverage };
  }

  /** Mês (até ontem, se corrente) e período de comparação, que já é passado e conta como fechado. */
  private async coverage(organizationId: OrganizationId, period: CashFlowPeriod, today: string): Promise<CashFlowReport["coverage"]> {
    if (!this.statementCoverage) return null;
    const expected = expectedCoverageWindow(period, today);
    const [current, previous] = await Promise.all([
      this.statementCoverage.coverage(organizationId, expected.from, expected.to),
      this.statementCoverage.coverage(organizationId, period.previous.from, period.previous.to),
    ]);
    return {
      current: summarizeCoverage(current, expected, period.isCurrentMonth),
      previous: summarizeCoverage(previous, period.previous, false),
    };
  }

  private async window(organizationId: OrganizationId, from: string, to: string): Promise<CashFlowWindowData> {
    const [debits, credits] = await Promise.all([
      this.bankMovements.listDebits(organizationId, from, to),
      this.bankMovements.listCredits(organizationId, from, to),
    ]);
    return {
      debits: debits.map(({ description, ...d }) => ({ ...d, kind: this.movementKind.describe(description, "debit").kind })),
      credits: credits.map(({ description, ...c }) => ({ ...c, ...this.movementKind.describe(description, "credit") })),
    };
  }
}
