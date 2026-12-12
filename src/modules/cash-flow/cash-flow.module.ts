import type { LoanSplitsPort } from "../loans/domain/ports/in/loan.ports.js";
import { LoanAwareExpenseSourceRead, LoanChargesBankMovementRead, LoansSplitReadAdapter } from "./adapters/out/loan-split.adapters.js";
import type { Router } from "express";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import type { DescribeMovementPort } from "../bank-statements/domain/ports/in/describe-movement.port.js";
import type { GetPayableSummaryPort } from "../payable-entries/domain/ports/in/payable-entry.ports.js";
import type { GetInvoiceAlertsPort } from "../invoices/domain/ports/in/invoice.ports.js";
import type { GetSummaryPort as VendusGetSummaryPort } from "../vendus/domain/ports/in/get-summary.port.js";
import type { GetStoredMonthTotalsPort } from "../sales-analysis/domain/ports/in/sales-analysis.ports.js";
import type { GetPlatformMarginReportPort } from "../delivery-platforms/domain/ports/in/platform-margin-report.port.js";

import {
  BankStatementsMovementReadAdapter,
  FinancialBaseCostCenterCatalogAdapter,
  InvoicesCategoryVatRatioAdapter,
  OwnersBankBalanceReadAdapter,
  OwnersExpenseSourceReadAdapter,
} from "./adapters/out/owner-reads.adapters.js";
import type { BankMovementFinanceReadPort } from "../bank-statements/domain/ports/in/finance-read.port.js";
import type { InvoiceFinanceReadPort } from "../invoices/domain/ports/in/finance-read.ports.js";
import type { PayableFinanceReadPort } from "../payable-entries/domain/ports/in/finance-read.port.js";
import type { OccurrenceFinanceReadPort } from "../payable-recurrences/domain/ports/in/finance-read.port.js";
import type { ListAccountsForBalancesPort } from "../bank-accounts/domain/ports/in/finance-read.port.js";
import type { GetCostCenterCatalogPort } from "../financial-base/domain/ports/in/cost-center-catalog.port.js";
import { BankStatementsMovementKindAdapter } from "./adapters/out/bank-statements-movement-kind.adapter.js";
import { PayableEntriesSummaryAdapter } from "./adapters/out/payable-entries-summary.adapter.js";
import { InvoiceAlertsToReviewAdapter } from "./adapters/out/invoice-alerts-to-review.adapter.js";
import { VendusRestaurantSalesAdapter } from "./adapters/out/vendus-restaurant-sales.adapter.js";
import { VendusDailyPaymentsAdapter } from "./adapters/out/vendus-daily-payments.adapter.js";
import { DeliveryPlatformsStatementsAdapter } from "./adapters/out/delivery-platforms-statements.adapter.js";
import { SalesAnalysisPlatformSalesAdapter } from "./adapters/out/sales-analysis-platform-sales.adapter.js";
import { SupabaseDreParametersRepository } from "./adapters/out/supabase-dre-parameters.repository.js";
import { GetCashFlowUseCase } from "./application/use-cases/get-cash-flow.use-case.js";
import { BankStatementsCoverageAdapter } from "./adapters/out/bank-statements-coverage.adapter.js";
import { BankStatementsMovementJustifyAdapter, FinancialBasePassThroughCategoryAdapter } from "./adapters/out/pass-through.adapters.js";
import { ConfirmPassThroughUseCase } from "./application/use-cases/confirm-pass-through.use-case.js";
import type { ClassifyMovementPort } from "../bank-statements/domain/ports/in/bank-statement.ports.js";
import type { CreateCostCenterCategoryPort, ListCostCenterCategoriesPort } from "../financial-base/domain/ports/in/cost-center-category.ports.js";
import type { GetStatementCoveragePort } from "../bank-statements/domain/ports/in/statement-coverage.port.js";
import { GetCashFlowToHandleUseCase } from "./application/use-cases/get-cash-flow-to-handle.use-case.js";
import { GetDreEntriesUseCase, GetDreUseCase } from "./application/use-cases/get-dre.use-case.js";
import { GetSalesReconciliationUseCase } from "./application/use-cases/get-sales-reconciliation.use-case.js";
import { GetDreParametersUseCase, SaveDreDeliveryExtrasUseCase, SaveDreParametersUseCase } from "./application/use-cases/dre-parameters.use-case.js";
import { GetDreRestaurantSalesUseCase } from "./application/use-cases/get-dre-restaurant-sales.use-case.js";
import { CashFlowController } from "./adapters/in/cash-flow.controller.js";

export interface CashFlowModule {
  router: Router;
}

export interface CashFlowModuleDeps {
  /**
   * Leituras dos outros módulos pelas portas dos donos (F6b-3): este módulo já não lê tabelas alheias.
   */
  reads: {
    bankMovements: BankMovementFinanceReadPort;
    invoices: InvoiceFinanceReadPort;
    payables: PayableFinanceReadPort;
    occurrences: OccurrenceFinanceReadPort;
    bankAccounts: ListAccountsForBalancesPort;
    costCenterCatalog: GetCostCenterCatalogPort;
  };
  describeMovement: DescribeMovementPort;
  getPayableSummary: GetPayableSummaryPort;
  getInvoiceAlerts: GetInvoiceAlertsPort;
  vendusGetSummary: VendusGetSummaryPort;
  /** Margem por plataforma pelos extratos importados (módulo `delivery-platforms`): a DRE usa-a quando há extratos. */
  deliveryMarginReport?: GetPlatformMarginReportPort;
  /** Totais guardados na Análise de Vendas (módulo `sales-analysis`): a DRE lê daí as vendas da AirMenu. */
  salesAnalysisTotals?: GetStoredMonthTotalsPort;
  /** Empréstimos (módulo `loans`): repartição das prestações e encargos da contratação. */
  loanSplits?: LoanSplitsPort;
  /** Cobertura dos extratos por conta (bank-statements): aviso de mês incompleto no Fluxo de caixa e na DRE. */
  getStatementCoverage?: GetStatementCoveragePort;
  /** Passagens (fluxo V2): justificar os dois movimentos (bank-statements) na categoria «Passagens» (financial-base). */
  passThrough?: { classifyMovement: ClassifyMovementPort; listCostCenterCategories: ListCostCenterCategoriesPort; createCostCenterCategory: CreateCostCenterCategoryPort };
}

/**
 * Composition root do módulo cash-flow — «Fluxo de caixa», «DRE» e «Conferência de vendas» do Mapa de
 * rentabilidade, a partir da conciliação bancária. Instanciado em `server.ts` DEPOIS de
 * `bank-statements`, `payable-entries`, `invoices` e `vendus`, para receber as suas portas de entrada
 * (D10). Os dados do banco, das faturas, das contas a pagar, das recorrências e dos centros de custo são
 * lidos pelas portas de entrada desses módulos (F6b-3); só lê e escreve as suas próprias tabelas
 * (parâmetros mensais da DRE, `dre_monthly_parameters`).
 */
export function createCashFlowModule(deps: CashFlowModuleDeps): CashFlowModule {
  const { reads } = deps;
  const bankMovements = new BankStatementsMovementReadAdapter(reads.bankMovements);
  const expenseSources = new OwnersExpenseSourceReadAdapter({
    invoices: reads.invoices,
    movements: reads.bankMovements,
    payables: reads.payables,
    occurrences: reads.occurrences,
  });
  const catalog = new FinancialBaseCostCenterCatalogAdapter(reads.costCenterCatalog);
  const movementKind = new BankStatementsMovementKindAdapter(deps.describeMovement);
  const parameters = new SupabaseDreParametersRepository(createScopedQuery);
  const categoryVatRatios = new InvoicesCategoryVatRatioAdapter(reads.invoices);
  // Empréstimos: prestações repartidas (fluxo de caixa e DRE) e encargos da contratação (só DRE).
  const loanRead = deps.loanSplits ? new LoansSplitReadAdapter(deps.loanSplits) : null;
  const sourcesWithLoans = loanRead ? new LoanAwareExpenseSourceRead(expenseSources, loanRead) : expenseSources;
  const dreMovements = loanRead ? new LoanChargesBankMovementRead(bankMovements, loanRead) : bankMovements;

  // Aviso de mês incompleto: cobertura dos extratos pelo bank-statements (sem a porta → `coverage: null`).
  const statementCoverage = deps.getStatementCoverage ? new BankStatementsCoverageAdapter(deps.getStatementCoverage) : null;
  const getCashFlow = new GetCashFlowUseCase(bankMovements, sourcesWithLoans, catalog, movementKind, undefined, statementCoverage, new OwnersBankBalanceReadAdapter(reads.bankAccounts, reads.bankMovements));
  const getToHandle = new GetCashFlowToHandleUseCase(
    new PayableEntriesSummaryAdapter(deps.getPayableSummary),
    new InvoiceAlertsToReviewAdapter(deps.getInvoiceAlerts),
  );
  const restaurantSales = new VendusRestaurantSalesAdapter(deps.vendusGetSummary);
  const getDre = new GetDreUseCase(
    dreMovements,
    sourcesWithLoans,
    catalog,
    movementKind,
    restaurantSales,
    parameters,
    categoryVatRatios,
    expenseSources,
    undefined,
    deps.deliveryMarginReport ? new DeliveryPlatformsStatementsAdapter(deps.deliveryMarginReport) : null,
    deps.salesAnalysisTotals ? new SalesAnalysisPlatformSalesAdapter(deps.salesAnalysisTotals) : null,
    statementCoverage,
  );
  const getSalesReconciliation = new GetSalesReconciliationUseCase(
    bankMovements,
    movementKind,
    new VendusDailyPaymentsAdapter(deps.vendusGetSummary),
    parameters,
  );
  const controller = new CashFlowController(
    getCashFlow,
    getToHandle,
    getDre,
    getSalesReconciliation,
    new GetDreParametersUseCase(parameters),
    new SaveDreParametersUseCase(parameters),
    new GetDreRestaurantSalesUseCase(restaurantSales, parameters),
    new GetDreEntriesUseCase(dreMovements, sourcesWithLoans, catalog, movementKind, parameters, categoryVatRatios, expenseSources),
    new SaveDreDeliveryExtrasUseCase(parameters),
    getCashFlow,
    deps.passThrough
      ? new ConfirmPassThroughUseCase(
          getCashFlow,
          new FinancialBasePassThroughCategoryAdapter(deps.passThrough.listCostCenterCategories, deps.passThrough.createCostCenterCategory),
          new BankStatementsMovementJustifyAdapter(deps.passThrough.classifyMovement),
        )
      : null,
  );
  return { router: controller.router };
}
