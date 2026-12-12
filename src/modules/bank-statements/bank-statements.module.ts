import { ResolvePartialStatementBalancesUseCase } from "./application/use-cases/resolve-partial-statement-balances.use-case.js";
import { ListAccountMovementsUseCase } from "./application/use-cases/list-account-movements.use-case.js";
import type { ListAccountMovementsPort } from "./domain/ports/in/account-movements.ports.js";
import type { ClassifyMovementPort, CreateReconciliationRulePort } from "./domain/ports/in/bank-statement.ports.js";
import { PayableRecurrencesOccurrencePaymentAdapter } from "./adapters/out/payable-recurrences-occurrence-payment.adapter.js";
import type { ReopenOccurrenceFromBankPort, SettleOccurrenceFromBankPort } from "../payable-recurrences/domain/ports/in/bank-payment.ports.js";
import type { ReopenInvoiceFromBankPort, SetInvoiceReconciliationStatusPort, SettleInvoiceFromBankPort } from "../invoices/domain/ports/in/bank-payment.ports.js";
import type { GetRecurrenceForBankRulePort, ListPayeeRecurrencesForBankPort, SettleRecurrenceFromBankPort } from "../payable-recurrences/domain/ports/in/bank-payment.ports.js";
import { PayableRecurrencesRuleTargetAdapter } from "./adapters/out/payable-recurrences-rule-target.adapter.js";
import { InvoicesInvoicePaymentAdapter } from "./adapters/out/invoices-invoice-payment.adapter.js";
import { GroupedSettlementPaymentCascadeWrite, InvoicePaymentCascadeWrite } from "./adapters/out/invoice-payment-cascade.decorators.js";
import { BankAccountsStatementAccountAdapter } from "./adapters/out/bank-accounts-statement-account.adapter.js";
import { PreviewStatementAccountUseCase } from "./application/use-cases/preview-statement-account.use-case.js";
import type { ListBanksPort, ResolveStatementAccountPort } from "../bank-accounts/domain/ports/in/bank-accounts.ports.js";
import { ReadStatementPdfUseCase } from "./application/use-cases/read-statement-pdf.use-case.js";
import { PdfjsStatementTextAdapter } from "./adapters/out/pdfjs-statement-text.adapter.js";
import { DescribeMovementUseCase } from "./application/use-cases/describe-movement.use-case.js";
import type { DescribeMovementPort } from "./domain/ports/in/describe-movement.port.js";
import type { Router } from "express";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";

// Adapters out
import { SupabaseBankStatementImportRepository } from "./adapters/out/supabase-bank-statement-import.repository.js";
import { SupabaseBankMovementRepository } from "./adapters/out/supabase-bank-movement.repository.js";
import { SupabaseBankReconciliationRuleRepository } from "./adapters/out/supabase-bank-reconciliation-rule.repository.js";
import { SupabaseMovementMatchHintAdapter } from "./adapters/out/supabase-movement-match-hint.adapter.js";
import { SupabaseBankMovementEntityLinkRepository } from "./adapters/out/supabase-bank-movement-entity-link.repository.js";
import type { BankMovementFinanceReadPort } from "./domain/ports/in/finance-read.port.js";
import type { RecurrenceBankReadPort } from "./domain/ports/in/recurrence-read.port.js";
import type { InvoiceBankAccessPort } from "./domain/ports/in/invoice-bank-access.port.js";
import { InvoiceBankAccessUseCase } from "./application/use-cases/invoice-bank-access.use-case.js";
import { SupabaseInvoiceBankAccessAdapter } from "./adapters/out/supabase-invoice-bank-access.adapter.js";
import type { AccountStatementsCountPort, InvoicePaymentLinksPort } from "./domain/ports/in/supplier-statement-read.ports.js";
import { AccountStatementsCountUseCase, InvoicePaymentLinksUseCase } from "./application/use-cases/supplier-statement-read.use-cases.js";
import { SupabaseAccountStatementsCountAdapter, SupabaseInvoicePaymentLinksAdapter } from "./adapters/out/supabase-supplier-statement-read.adapters.js";
import { RecurrenceBankReadUseCase } from "./application/use-cases/recurrence-bank-read.use-case.js";
import { SupabaseRecurrenceBankReadAdapter } from "./adapters/out/supabase-recurrence-bank-read.adapter.js";
import { MovementFinanceReadUseCase } from "./application/use-cases/movement-finance-read.use-case.js";
import { SupabaseMovementFinanceReadAdapter } from "./adapters/out/supabase-movement-finance-read.adapter.js";
import { InvoicesReconciliationWriteAdapter } from "./adapters/out/invoices-reconciliation-write.adapter.js";
import { SupabaseGroupedSettlementWriteAdapter } from "./adapters/out/supabase-grouped-settlement-write.adapter.js";
import { FinancialBaseSupplierNameReadAdapter } from "./adapters/out/financial-base-supplier-name-read.adapter.js";

// Use cases
import { ImportBankStatementUseCase } from "./application/use-cases/import-bank-statement.use-case.js";
import { ListBankStatementsUseCase } from "./application/use-cases/list-bank-statements.use-case.js";
import { GetBankStatementUseCase } from "./application/use-cases/get-bank-statement.use-case.js";
import { ReconcileMovementUseCase } from "./application/use-cases/reconcile-movement.use-case.js";
import { ClassifyMovementUseCase } from "./application/use-cases/classify-movement.use-case.js";
import { ApplyAutoRulesUseCase } from "./application/use-cases/apply-auto-rules.use-case.js";
import { SuggestMatchesUseCase } from "./application/use-cases/suggest-matches.use-case.js";
import { CreateReconciliationRuleUseCase } from "./application/use-cases/create-reconciliation-rule.use-case.js";
import { ListReconciliationRulesUseCase } from "./application/use-cases/list-reconciliation-rules.use-case.js";
import { DeleteReconciliationRuleUseCase } from "./application/use-cases/delete-reconciliation-rule.use-case.js";
import { UpdateReconciliationRuleUseCase } from "./application/use-cases/update-reconciliation-rule.use-case.js";
import { CloseStatementUseCase } from "./application/use-cases/close-statement.use-case.js";
import { DeleteBankStatementUseCase } from "./application/use-cases/delete-bank-statement.use-case.js";
import { UpdateStatementBalancesUseCase } from "./application/use-cases/update-statement-balances.use-case.js";
import { FindMovementCandidatesUseCase } from "./application/use-cases/find-movement-candidates.use-case.js";
import { UploadMovementDocumentUseCase } from "./application/use-cases/upload-movement-document.use-case.js";
import { LinkStatementToAccountUseCase } from "./application/use-cases/link-statement-to-account.use-case.js";
import { GetAccountCalendarUseCase } from "./application/use-cases/get-account-calendar.use-case.js";
import { GetAccountMonthDetailUseCase } from "./application/use-cases/get-account-month-detail.use-case.js";
import { GetMovementsLinkedToInvoiceUseCase } from "./application/use-cases/get-movements-linked-to-invoice.use-case.js";
import { GetInvoiceOpenBalancesUseCase } from "./application/use-cases/get-invoice-open-balances.use-case.js";
import { ListPendingBankConfirmationsUseCase } from "./application/use-cases/list-pending-bank-confirmations.use-case.js";
import { SuggestInvoicePaymentsUseCase } from "./application/use-cases/suggest-invoice-payments.use-case.js";
import { UnreconcileMovementUseCase } from "./application/use-cases/unreconcile-movement.use-case.js";
import { SearchOccurrenceCandidatesUseCase } from "./application/use-cases/search-occurrence-candidates.use-case.js";
import { GetMonthlySuggestionsUseCase } from "./application/use-cases/get-monthly-suggestions.use-case.js";
import { GetGroupedSettlementSuggestionsUseCase } from "./application/use-cases/get-grouped-settlement-suggestions.use-case.js";
import { ConfirmGroupedSettlementUseCase } from "./application/use-cases/confirm-grouped-settlement.use-case.js";
import { SupabaseBankDocumentStorageAdapter } from "./adapters/out/supabase-bank-document-storage.adapter.js";
import { invoicesMatchReadAdapter, payableEntriesMatchReadAdapter, payableRecurrencesMatchReadAdapter } from "./adapters/out/owner-match-read.adapters.js";
import type { InvoiceBankMatchReadPort } from "../invoices/domain/ports/in/bank-match-read.port.js";
import type { PayableBankMatchReadPort } from "../payable-entries/domain/ports/in/bank-match-read.port.js";
import type { OccurrenceBankMatchReadPort } from "../payable-recurrences/domain/ports/in/bank-match-read.port.js";

// Adapter in
import { BankStatementController } from "./adapters/in/bank-statement.controller.js";

// Cross-module port
import type { BankAccountReadPort } from "./domain/ports/out/bank-account-read.port.js";
import type { GetStatementCoveragePort } from "./domain/ports/in/statement-coverage.port.js";
import { GetStatementCoverageUseCase } from "./application/use-cases/get-statement-coverage.use-case.js";
import { BankAccountsCoverageAccountsAdapter } from "./adapters/out/bank-accounts-coverage-accounts.adapter.js";
import { SupabaseMovementDaysReadAdapter } from "./adapters/out/supabase-movement-days-read.adapter.js";
import type { ListSuppliersPort } from "../financial-base/domain/ports/in/supplier.ports.js";

/**
 * Pagamentos das faturas para o extrato do fornecedor da financial-base (F6b-8). À parte do módulo porque a
 * financial-base é criada antes deste no `server.ts`.
 */
export function createInvoicePaymentLinks(): InvoicePaymentLinksPort {
  return new InvoicePaymentLinksUseCase(new SupabaseInvoicePaymentLinksAdapter(createScopedQuery));
}

/** Extratos de uma conta, para o bank-accounts não apagar contas com extratos (F6b-8; criado antes deste). */
export function createAccountStatementsCount(): AccountStatementsCountPort {
  return new AccountStatementsCountUseCase(new SupabaseAccountStatementsCountAdapter(createScopedQuery));
}

/**
 * Ligações e movimentos para o módulo invoices (F6b-6): histórico da fatura, limpeza ao apagar,
 * renumeração e valores ligados do razão. À parte do módulo porque as faturas são criadas antes deste.
 */
export function createInvoiceBankAccess(): InvoiceBankAccessPort {
  return new InvoiceBankAccessUseCase(new SupabaseInvoiceBankAccessAdapter(createScopedQuery));
}

/**
 * Movimentos e valores ligados para o módulo payable-recurrences (F6b-5). À parte do módulo porque as
 * Recorrências são criadas antes deste no `server.ts` (este módulo recebe portas delas).
 */
export function createRecurrenceBankRead(): RecurrenceBankReadPort {
  return new RecurrenceBankReadUseCase(new SupabaseRecurrenceBankReadAdapter(createScopedQuery));
}

/**
 * Composition root for the bank-statements module (spec B2 ticket 09).
 *
 * Only this file knows the concrete adapters. Following D2, adapters don't
 * construct their own `ScopedQuery`: they receive the `createScopedQuery`
 * factory injected here, and build a scoped helper per call — see the
 * module README's Ports section for the house style (established by
 * ticket 02, `bank-accounts`) this module follows.
 *
 * `bankAccountRead` is required, not optional: it comes from
 * bank-accounts' composition root (`createBankAccountsModule().accountRepo`,
 * itself a `BankAccountRepositoryPort` that structurally satisfies this
 * narrower port once both take `organizationId` first). This module holds
 * no `SupabaseClient` of its own and cannot build a fallback adapter — the
 * temporary fallback that used to query `bank_accounts` directly is gone
 * (see the module README's Ports section for the cross-module note).
 */
export function createBankStatementsModule(
  bankAccountRead: BankAccountReadPort,
  listSuppliers: ListSuppliersPort,
  resolveStatementAccount: ResolveStatementAccountPort | undefined,
  /** Portas do módulo payable-recurrences: pagar/reabrir a ocorrência ligada a um movimento. */
  recurrencePayment: {
    settle: SettleOccurrenceFromBankPort;
    reopen: ReopenOccurrenceFromBankPort;
    /** «Movimentos recorrentes» ligados a uma recorrência (rendas, salários). */
    settleRecurrence?: SettleRecurrenceFromBankPort;
    getRecurrence?: GetRecurrenceForBankRulePort;
    /** Recorrências pelo nome de quem recebe: regras sem recorrência também pagam o salário/renda. */
    listPayeeRecurrences?: ListPayeeRecurrencesForBankPort;
  } | undefined,
  /**
   * Portas do módulo invoices: fatura conciliada por inteiro → paga em cadeia; anulada → reabre;
   * `reconciliationStatus` grava o estado de conciliação (só o módulo invoices escreve na tabela, F6b).
   */
  invoicePayment: { settle: SettleInvoiceFromBankPort; reopen: ReopenInvoiceFromBankPort; reconciliationStatus: SetInvoiceReconciliationStatusPort },
  /** Porta do módulo bank-accounts: contas de todos os bancos, para a cobertura dos extratos (aviso de mês incompleto). */
  listBanks: ListBanksPort,
  /** Leituras dos donos (F6b-4): faturas, contas a pagar e ocorrências para associar aos movimentos. */
  matchReads: { invoices: InvoiceBankMatchReadPort; payables: PayableBankMatchReadPort; occurrences: OccurrenceBankMatchReadPort },
): { router: Router; describeMovement: DescribeMovementPort; getStatementCoverage: GetStatementCoveragePort; createReconciliationRule: CreateReconciliationRulePort; listAccountMovements: ListAccountMovementsPort; classifyMovement: ClassifyMovementPort; movementFinanceRead: BankMovementFinanceReadPort } {
  // V2 (F3): banco e conta encontrados ou criados a partir do extrato (módulo bank-accounts, D10).
  const accountResolver = resolveStatementAccount ? new BankAccountsStatementAccountAdapter(resolveStatementAccount) : undefined;
  // Adapters out
  const statementRepo = new SupabaseBankStatementImportRepository(createScopedQuery);
  const movementRepo = new SupabaseBankMovementRepository(createScopedQuery);
  const ruleRepo = new SupabaseBankReconciliationRuleRepository(createScopedQuery);
  const invoiceRead = invoicesMatchReadAdapter(matchReads.invoices);
  const payableRead = payableEntriesMatchReadAdapter(matchReads.payables);
  const movementHint = new SupabaseMovementMatchHintAdapter(createScopedQuery);
  const entityLinkRepo = new SupabaseBankMovementEntityLinkRepository(createScopedQuery);
  // Obrigatório: conciliar uma fatura por inteiro é pagá-la, e só o módulo invoices o faz (ADR-0047).
  const invoicePaymentAdapter = new InvoicesInvoicePaymentAdapter(invoicePayment.settle, invoicePayment.reopen);
  const baseInvoiceReconciliationWrite = new InvoicesReconciliationWriteAdapter(invoicePayment.reconciliationStatus);
  const invoiceReconciliationWrite = new InvoicePaymentCascadeWrite(baseInvoiceReconciliationWrite, invoiceRead, invoicePaymentAdapter);
  const occurrenceRead = payableRecurrencesMatchReadAdapter(matchReads.occurrences);
  const baseGroupedSettlementWrite = new SupabaseGroupedSettlementWriteAdapter(createScopedQuery);
  const supplierNameRead = new FinancialBaseSupplierNameReadAdapter(listSuppliers);

  // Use cases
  const listStatements = new ListBankStatementsUseCase(statementRepo);
  const getStatement = new GetBankStatementUseCase(statementRepo, movementRepo, entityLinkRepo);
  // Recorrências (payable-recurrences, ligado em server.ts): movimento ligado a uma ocorrência → paga.
  const occurrencePayment = recurrencePayment
    ? new PayableRecurrencesOccurrencePaymentAdapter(recurrencePayment.settle, recurrencePayment.reopen)
    : undefined;
  // Regras ligadas a recorrências: a regra paga a ocorrência do mês (rendas, salários).
  const recurrenceLinking =
    occurrencePayment && recurrencePayment?.settleRecurrence && recurrencePayment.getRecurrence
      ? { target: new PayableRecurrencesRuleTargetAdapter(recurrencePayment.getRecurrence, recurrencePayment.settleRecurrence, recurrencePayment.listPayeeRecurrences), occurrencePayment }
      : undefined;
  const reconcileMovement = new ReconcileMovementUseCase(movementRepo, movementHint, invoiceRead, payableRead, entityLinkRepo, invoiceReconciliationWrite, occurrencePayment);
  const unreconcileMovement = new UnreconcileMovementUseCase(movementRepo, entityLinkRepo, invoiceRead, invoiceReconciliationWrite, occurrencePayment);
  const classifyMovement = new ClassifyMovementUseCase(movementRepo, occurrencePayment, { linkRepo: entityLinkRepo, unreconcile: unreconcileMovement });
  const importStatement = new ImportBankStatementUseCase(statementRepo, movementRepo, bankAccountRead, accountResolver, ruleRepo, recurrenceLinking);
  const applyAutoRules = new ApplyAutoRulesUseCase(statementRepo, movementRepo, ruleRepo, recurrenceLinking);
  const suggestMatches = new SuggestMatchesUseCase(
    statementRepo,
    movementRepo,
    invoiceRead,
    payableRead,
    movementHint,
  );
  const ruleBackfill = { movementRepo, statementRepo, occurrenceRead, ...(recurrenceLinking && { recurrenceLinking }) };
  const createRule = new CreateReconciliationRuleUseCase(ruleRepo, ruleBackfill);
  const updateRule = new UpdateReconciliationRuleUseCase(ruleRepo, ruleBackfill);
  const listRules = new ListReconciliationRulesUseCase(ruleRepo, movementRepo);
  const deleteRule = new DeleteReconciliationRuleUseCase(ruleRepo, movementRepo);
  const closeStatement = new CloseStatementUseCase(statementRepo, movementRepo);
  const deleteStatement = new DeleteBankStatementUseCase(statementRepo, { movementRepo, linkRepo: entityLinkRepo, invoiceRead, invoiceReconciliationWrite, ...(occurrencePayment && { occurrencePayment }) });
  const updateBalances = new UpdateStatementBalancesUseCase(statementRepo);
  const findMovementCandidates = new FindMovementCandidatesUseCase(movementRepo, invoiceRead, payableRead, movementHint, entityLinkRepo);
  const documentStorage = new SupabaseBankDocumentStorageAdapter();
  const uploadMovementDocument = new UploadMovementDocumentUseCase(movementRepo, documentStorage);
  const linkStatementToAccount = new LinkStatementToAccountUseCase(statementRepo, bankAccountRead, movementRepo);
  const getAccountCalendar = new GetAccountCalendarUseCase(movementRepo, statementRepo);
  const getAccountMonthDetail = new GetAccountMonthDetailUseCase(movementRepo, entityLinkRepo);
  const getMovementsLinkedToInvoice = new GetMovementsLinkedToInvoiceUseCase(entityLinkRepo, movementRepo);
  const getInvoiceOpenBalances = new GetInvoiceOpenBalancesUseCase(entityLinkRepo, invoiceRead);
  const searchOccurrenceCandidates = new SearchOccurrenceCandidatesUseCase(occurrenceRead);
  const getMonthlySuggestions = new GetMonthlySuggestionsUseCase(movementRepo, findMovementCandidates, occurrenceRead);
  const getGroupedSettlementSuggestions = new GetGroupedSettlementSuggestionsUseCase(
    movementRepo,
    findMovementCandidates,
    movementHint,
    invoiceRead,
    entityLinkRepo,
    supplierNameRead,
  );
  const groupedSettlementWrite = new GroupedSettlementPaymentCascadeWrite(baseGroupedSettlementWrite, invoiceRead, movementRepo, entityLinkRepo, invoicePaymentAdapter, baseInvoiceReconciliationWrite, occurrencePayment);
  const confirmGroupedSettlement = new ConfirmGroupedSettlementUseCase(groupedSettlementWrite);

  // Adapter in
  const suggestInvoicePayments = new SuggestInvoicePaymentsUseCase(invoiceRead, entityLinkRepo, movementRepo, movementHint);
  const coverageAccounts = new BankAccountsCoverageAccountsAdapter(listBanks);
  const movementDays = new SupabaseMovementDaysReadAdapter(createScopedQuery);
  const controller = new BankStatementController(
    importStatement,
    listStatements,
    getStatement,
    reconcileMovement,
    classifyMovement,
    applyAutoRules,
    suggestMatches,
    createRule,
    listRules,
    deleteRule,
    closeStatement,
    deleteStatement,
    updateBalances,
    findMovementCandidates,
    uploadMovementDocument,
    linkStatementToAccount,
    getAccountCalendar,
    getAccountMonthDetail,
    getMovementsLinkedToInvoice,
    getInvoiceOpenBalances,
    unreconcileMovement,
    searchOccurrenceCandidates,
    getMonthlySuggestions,
    getGroupedSettlementSuggestions,
    confirmGroupedSettlement,
    new ReadStatementPdfUseCase(new PdfjsStatementTextAdapter()),
    accountResolver ? new PreviewStatementAccountUseCase(accountResolver) : undefined,
    updateRule,
    suggestInvoicePayments,
    new ResolvePartialStatementBalancesUseCase(statementRepo, movementRepo),
    new ListPendingBankConfirmationsUseCase(invoiceRead, entityLinkRepo, suggestInvoicePayments, statementRepo, coverageAccounts, movementDays),
  );

  // Para o módulo cash-flow (ligado em server.ts): tipo genérico de um movimento.
  // Cobertura dos extratos por conta, para o cash-flow avisar de um mês incompleto (sem rota HTTP).
  const getStatementCoverage = new GetStatementCoverageUseCase(statementRepo, coverageAccounts, movementDays);

  // Para o módulo loans (ligado em server.ts): movimento recorrente da prestação e movimentos da conta.
  return {
    router: controller.router,
    describeMovement: new DescribeMovementUseCase(),
    getStatementCoverage,
    createReconciliationRule: createRule,
    listAccountMovements: new ListAccountMovementsUseCase(movementRepo),
    // Para o cash-flow: confirmar uma passagem justifica os dois movimentos como no painel.
    classifyMovement,
    // Para o cash-flow: movimentos, ligações e saldos do Fluxo de caixa / DRE (F6b-3).
    movementFinanceRead: new MovementFinanceReadUseCase(new SupabaseMovementFinanceReadAdapter(createScopedQuery)),
  };
}
