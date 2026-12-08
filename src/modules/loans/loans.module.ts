import type { Router } from "express";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import { createLoanRouter } from "./adapters/in/loan.controller.js";
import { BankStatementsAccountDebitsAdapter, FinancialBaseLoanCategoriesAdapter, RecurrenceProvisionAdapter } from "./adapters/out/cross-module.adapters.js";
import { SupabaseLoanRepository } from "./adapters/out/supabase-loan.repository.js";
import { CreateLoanUseCase, GetLoanUseCase, ListLoansUseCase, LoanSplitsService, PreviewLoanUseCase, UpdateLoanUseCase } from "./application/use-cases/loan.use-cases.js";
import type { LoanSplitsPort } from "./domain/ports/in/loan.ports.js";
import type { ListAccountMovementsPort } from "../bank-statements/domain/ports/in/account-movements.ports.js";
import type { CreateReconciliationRulePort } from "../bank-statements/domain/ports/in/bank-statement.ports.js";
import type { CreateRecurrencePort } from "../payable-recurrences/domain/ports/in/recurrence.ports.js";
import type { SetOccurrenceForecastsPort } from "../payable-recurrences/domain/ports/in/occurrence-forecast.ports.js";
import type { CreateCostCenterCategoryPort, ListCostCenterCategoriesPort } from "../financial-base/domain/ports/in/cost-center-category.ports.js";

export interface LoansModuleDeps {
  /** bank-statements: movimentos da conta e criação do movimento recorrente da prestação. */
  listAccountMovements: ListAccountMovementsPort;
  createReconciliationRule: CreateReconciliationRulePort;
  /** payable-recurrences: recorrência «Prestação» e previsto de cada mês. */
  createRecurrence: CreateRecurrencePort;
  setOccurrenceForecasts: SetOccurrenceForecastsPort;
  /** financial-base: categorias do capital e dos encargos. */
  listCostCenterCategories: ListCostCenterCategoriesPort;
  createCostCenterCategory: CreateCostCenterCategoryPort;
}

/** Composition root do módulo loans: único sítio que conhece os adapters concretos. */
export function createLoansModule(deps: LoansModuleDeps): { router: Router; loanSplits: LoanSplitsPort } {
  const repo = new SupabaseLoanRepository(createScopedQuery);
  const debits = new BankStatementsAccountDebitsAdapter(deps.listAccountMovements);
  const provision = new RecurrenceProvisionAdapter(deps.createRecurrence, deps.setOccurrenceForecasts, deps.createReconciliationRule);
  const categories = new FinancialBaseLoanCategoriesAdapter(deps.listCostCenterCategories, deps.createCostCenterCategory);

  const router = createLoanRouter({
    listLoans: new ListLoansUseCase(repo, debits),
    getLoan: new GetLoanUseCase(repo, debits),
    previewLoan: new PreviewLoanUseCase(debits),
    createLoan: new CreateLoanUseCase(repo, debits, provision, categories),
    updateLoan: new UpdateLoanUseCase(repo, debits, provision),
  });
  // Para o módulo cash-flow (ligado em server.ts): repartição das prestações e encargos da contratação.
  return { router, loanSplits: new LoanSplitsService(repo) };
}
