import type { CreateRecurrencePort } from "./domain/ports/in/recurrence.ports.js";
import type { SetOccurrenceForecastsPort } from "./domain/ports/in/occurrence-forecast.ports.js";
import { SetOccurrenceForecastsUseCase } from "./application/use-cases/set-occurrence-forecasts.use-case.js";
import type { GetRecurrenceForBankRulePort, ListPayeeRecurrencesForBankPort, ReopenOccurrenceFromBankPort, SettleOccurrenceFromBankPort, SettleRecurrenceFromBankPort } from "./domain/ports/in/bank-payment.ports.js";
import { GetRecurrenceForBankRuleUseCase, ListPayeeRecurrencesForBankUseCase, ReopenOccurrenceFromBankUseCase, SettleOccurrenceFromBankUseCase, SettleRecurrenceFromBankUseCase } from "./application/use-cases/occurrence-bank-payment.use-cases.js";
import type { Router } from "express";
import type { OccurrenceInvoicePaymentPort } from "./domain/ports/out/invoice-payment.port.js";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import type { OccurrenceFinanceReadPort } from "./domain/ports/in/finance-read.port.js";
import type { OccurrenceBankMatchReadPort } from "./domain/ports/in/bank-match-read.port.js";
import type { SupplierCategoryHintPort } from "./domain/ports/in/supplier-category-hint.port.js";
import { SupplierCategoryHintUseCase } from "./application/use-cases/supplier-category-hint.use-case.js";
import { SupabaseSupplierCategoryHintAdapter } from "./adapters/out/supabase-supplier-category-hint.adapter.js";
import { OccurrenceBankMatchReadUseCase } from "./application/use-cases/occurrence-bank-match-read.use-case.js";
import { SupabaseOccurrenceBankMatchReadAdapter } from "./adapters/out/supabase-occurrence-bank-match-read.adapter.js";
import { OccurrenceFinanceReadUseCase } from "./application/use-cases/occurrence-finance-read.use-case.js";
import { SupabaseOccurrenceFinanceReadAdapter } from "./adapters/out/supabase-occurrence-finance-read.adapter.js";

// Adapters out
import { SupabaseRecurrenceRepository } from "./adapters/out/supabase-recurrence.repository.js";
import { SupabaseOccurrenceRepository } from "./adapters/out/supabase-occurrence.repository.js";
import { SupabaseRecurrenceDocumentStorageAdapter } from "./adapters/out/supabase-document-storage.adapter.js";
import {
  BankStatementsInvoiceAllocatedAmountAdapter,
  BankStatementsMovementLinkReadAdapter,
  invoicesReadAdapter,
  peopleEmployeeDirectoryAdapter,
} from "./adapters/out/owner-reads.adapters.js";
import type { RecurrenceInvoiceReadPort } from "../invoices/domain/ports/in/recurrence-read.port.js";
import type { RecurrenceBankReadPort } from "../bank-statements/domain/ports/in/recurrence-read.port.js";
import type { EmployeeDirectoryPort } from "../people/domain/ports/in/employee-directory.port.js";

// Use cases — recorrências
import { CreateRecurrenceUseCase } from "./application/use-cases/create-recurrence.use-case.js";
import { UpdateRecurrenceUseCase } from "./application/use-cases/update-recurrence.use-case.js";
import { PauseRecurrenceUseCase } from "./application/use-cases/pause-recurrence.use-case.js";
import { ResumeRecurrenceUseCase } from "./application/use-cases/resume-recurrence.use-case.js";
import { CloseRecurrenceUseCase } from "./application/use-cases/close-recurrence.use-case.js";
import { ListRecurrencesUseCase } from "./application/use-cases/list-recurrences.use-case.js";
import { GetRecurrenceUseCase } from "./application/use-cases/get-recurrence.use-case.js";
import { ListRecurrenceEmployeesUseCase } from "./application/use-cases/list-recurrence-employees.use-case.js";

// Use cases — ocorrências
import { GenerateOccurrenceUseCase } from "./application/use-cases/generate-occurrence.use-case.js";
import { ListOccurrencesUseCase } from "./application/use-cases/list-occurrences.use-case.js";
import { GetOccurrenceUseCase } from "./application/use-cases/get-occurrence.use-case.js";
import { LinkInvoiceToOccurrenceUseCase } from "./application/use-cases/link-invoice-to-occurrence.use-case.js";
import { MarkOccurrenceAsPaidUseCase } from "./application/use-cases/mark-occurrence-as-paid.use-case.js";
import { CancelOccurrenceUseCase } from "./application/use-cases/cancel-occurrence.use-case.js";
import { GetLinkedInvoiceIdsUseCase } from "./application/use-cases/get-linked-invoice-ids.use-case.js";

// Use cases — batch e documentos
import { GenerateBatchOccurrencesUseCase } from "./application/use-cases/generate-batch-occurrences.use-case.js";
import { UploadRecurrenceDocumentUseCase } from "./application/use-cases/upload-recurrence-document.use-case.js";
import { DeleteRecurrenceDocumentUseCase } from "./application/use-cases/delete-recurrence-document.use-case.js";
import { UploadOccurrenceDocumentUseCase } from "./application/use-cases/upload-occurrence-document.use-case.js";
import { DeleteOccurrenceDocumentUseCase } from "./application/use-cases/delete-occurrence-document.use-case.js";
import { GetRecurrenceSummaryUseCase } from "./application/use-cases/get-summary.use-case.js";
import { GetMonthlySummaryUseCase } from "./application/use-cases/get-monthly-summary.use-case.js";
import { ListOccurrencesForPeriodUseCase } from "./application/use-cases/list-occurrences-for-period.use-case.js";

// Use cases — fatura ↔ recorrência
import { LinkInvoiceToRecurrenceUseCase } from "./application/use-cases/link-invoice-to-recurrence.use-case.js";
import { AutoLinkInvoiceUseCase } from "./application/use-cases/auto-link-invoice.use-case.js";
import { GetInvoiceRecurrenceStatusUseCase } from "./application/use-cases/get-invoice-recurrence-status.use-case.js";
import { UnlinkInvoiceFromOccurrenceUseCase } from "./application/use-cases/unlink-invoice-from-occurrence.use-case.js";
import { ReleaseInvoiceLinksUseCase } from "./application/use-cases/release-invoice-links.use-case.js";
import type { AutoLinkInvoicePort, ReleaseInvoiceLinksPort, SyncOccurrencePaymentFromInvoicePort } from "./domain/ports/in/invoice-link.ports.js";
import { SyncOccurrencePaymentFromInvoiceUseCase } from "./application/use-cases/sync-occurrence-payment-from-invoice.use-case.js";

// Adapter in
import { createRecurrenceRouter } from "./adapters/in/recurrence.controller.js";

export interface PayableRecurrencesModule {
  router: Router;
  /** Para o módulo invoices (ligado em server.ts): associar uma fatura lançada. */
  autoLinkInvoice: AutoLinkInvoicePort;
  /** Para o módulo invoices: fatura apagada → desfaz associações não pagas. */
  releaseInvoiceLinks: ReleaseInvoiceLinksPort;
  /** Para o módulo invoices: fatura paga/reaberta → a ocorrência ligada acompanha (F6). */
  syncOccurrencePayment: SyncOccurrencePaymentFromInvoicePort;
  /** Para o módulo cash-flow: fatura, categoria do contrato, mês e nome das ocorrências conciliadas (F6b-3). */
  occurrenceFinanceRead: OccurrenceFinanceReadPort;
  /** Para o módulo bank-statements: ocorrências sem fatura para associar a um movimento (F6b-4). */
  occurrenceBankMatchRead: OccurrenceBankMatchReadPort;
  /** Para o módulo invoices: categoria sugerida pelas recorrências ativas do fornecedor (F6b-6). */
  supplierCategoryHint: SupplierCategoryHintPort;
  /** Para o módulo bank-statements: movimento ligado a uma ocorrência → paga; desconciliado → reabre. */
  settleOccurrenceFromBank: SettleOccurrenceFromBankPort;
  reopenOccurrenceFromBank: ReopenOccurrenceFromBankPort;
  /** Para o módulo bank-statements: «movimento recorrente» ligado a uma recorrência → paga a ocorrência do mês. */
  settleRecurrenceFromBank: SettleRecurrenceFromBankPort;
  getRecurrenceForBankRule: GetRecurrenceForBankRulePort;
  listPayeeRecurrencesForBank: ListPayeeRecurrencesForBankPort;
  /** Para o módulo loans: criar a recorrência «Prestação» e pôr o previsto de cada mês (plano do empréstimo). */
  createRecurrence: CreateRecurrencePort;
  setOccurrenceForecasts: SetOccurrenceForecastsPort;
}

/**
 * Composition root do módulo payable-recurrences (spec B2 ticket 06; ver a
 * secção Ports do README do módulo, e o padrão estabelecido em bank-accounts,
 * spec B2 ticket 02).
 *
 * Único lugar que conhece as implementações concretas dos adapters. Seguindo
 * D2, os adapters não constroem o seu próprio `ScopedQuery`: recebem o
 * factory `createScopedQuery` injectado aqui e constroem um helper escopado
 * por chamada. Todos os use cases e o domínio operam apenas contra
 * interfaces (ports).
 */
export interface PayableRecurrencesModuleDeps {
  /**
   * Leituras dos donos (F6b-5): faturas, banco e colaboradores. Fábricas à parte nesses módulos
   * (`createRecurrenceInvoiceRead`, `createRecurrenceBankRead`, `createEmployeeDirectory`), porque este
   * módulo é criado antes deles no `server.ts`.
   */
  reads: { invoices: RecurrenceInvoiceReadPort; bank: RecurrenceBankReadPort; employees: EmployeeDirectoryPort };
  /** Ocorrência com fatura → paga a fatura pelo módulo invoices (ligado em server.ts; criado depois deste). */
  invoicePayment?: OccurrenceInvoicePaymentPort;
}

export function createPayableRecurrencesModule(deps: PayableRecurrencesModuleDeps): PayableRecurrencesModule {
  // Adapters de saída
  const recurrenceRepo = new SupabaseRecurrenceRepository(createScopedQuery);
  const occurrenceRepo = new SupabaseOccurrenceRepository(createScopedQuery);
  const invoiceRead = invoicesReadAdapter(deps.reads.invoices);
  const documentStorage = new SupabaseRecurrenceDocumentStorageAdapter();
  const bankMovementLinkRead = new BankStatementsMovementLinkReadAdapter(deps.reads.bank);
  const invoiceAllocatedAmountRead = new BankStatementsInvoiceAllocatedAmountAdapter(deps.reads.bank);
  const employeeDirectory = peopleEmployeeDirectoryAdapter(deps.reads.employees);

  // Fatura ↔ recorrência
  const linkInvoiceToOccurrence = new LinkInvoiceToOccurrenceUseCase(occurrenceRepo, invoiceRead, deps.invoicePayment);
  const linkInvoiceToRecurrence = new LinkInvoiceToRecurrenceUseCase(recurrenceRepo, occurrenceRepo, linkInvoiceToOccurrence);
  const autoLinkInvoice = new AutoLinkInvoiceUseCase(recurrenceRepo, occurrenceRepo, invoiceRead, linkInvoiceToRecurrence);
  const releaseInvoiceLinks = new ReleaseInvoiceLinksUseCase(occurrenceRepo, invoiceRead);

  // Controller
  const router = createRecurrenceRouter({
    // Recorrências
    createRecurrence: new CreateRecurrenceUseCase(recurrenceRepo, employeeDirectory),
    updateRecurrence: new UpdateRecurrenceUseCase(recurrenceRepo, employeeDirectory, occurrenceRepo),
    pauseRecurrence: new PauseRecurrenceUseCase(recurrenceRepo),
    resumeRecurrence: new ResumeRecurrenceUseCase(recurrenceRepo),
    closeRecurrence: new CloseRecurrenceUseCase(recurrenceRepo, occurrenceRepo),
    listRecurrences: new ListRecurrencesUseCase(recurrenceRepo),
    getRecurrence: new GetRecurrenceUseCase(recurrenceRepo),
    listRecurrenceEmployees: new ListRecurrenceEmployeesUseCase(employeeDirectory),
    // Ocorrências
    generateOccurrence: new GenerateOccurrenceUseCase(recurrenceRepo, occurrenceRepo),
    listOccurrences: new ListOccurrencesUseCase(occurrenceRepo, bankMovementLinkRead, invoiceAllocatedAmountRead, invoiceRead),
    getOccurrence: new GetOccurrenceUseCase(occurrenceRepo, bankMovementLinkRead, invoiceAllocatedAmountRead, invoiceRead),
    linkInvoiceToOccurrence,
    markOccurrenceAsPaid: new MarkOccurrenceAsPaidUseCase(occurrenceRepo, invoiceRead, deps.invoicePayment),
    cancelOccurrence: new CancelOccurrenceUseCase(occurrenceRepo),
    getLinkedInvoiceIds: new GetLinkedInvoiceIdsUseCase(occurrenceRepo, invoiceRead),
    // Batch
    generateBatch: new GenerateBatchOccurrencesUseCase(recurrenceRepo, occurrenceRepo),
    // Documentos
    uploadRecurrenceDocument: new UploadRecurrenceDocumentUseCase(recurrenceRepo, documentStorage),
    deleteRecurrenceDocument: new DeleteRecurrenceDocumentUseCase(recurrenceRepo, documentStorage),
    uploadOccurrenceDocument: new UploadOccurrenceDocumentUseCase(occurrenceRepo, documentStorage),
    deleteOccurrenceDocument: new DeleteOccurrenceDocumentUseCase(occurrenceRepo, documentStorage),
    getRecurrenceSummary: new GetRecurrenceSummaryUseCase(occurrenceRepo),
    getMonthlySummary: new GetMonthlySummaryUseCase(
      recurrenceRepo,
      occurrenceRepo,
      bankMovementLinkRead,
      invoiceAllocatedAmountRead,
      invoiceRead,
    ),
    listOccurrencesForPeriod: new ListOccurrencesForPeriodUseCase(
      recurrenceRepo,
      occurrenceRepo,
      bankMovementLinkRead,
      invoiceAllocatedAmountRead,
      invoiceRead,
    ),
    getInvoiceRecurrenceStatus: new GetInvoiceRecurrenceStatusUseCase(recurrenceRepo, occurrenceRepo, invoiceRead),
    linkInvoiceToRecurrence,
    unlinkInvoiceFromOccurrence: new UnlinkInvoiceFromOccurrenceUseCase(occurrenceRepo),
  });

  return {
    router,
    autoLinkInvoice,
    releaseInvoiceLinks,
    syncOccurrencePayment: new SyncOccurrencePaymentFromInvoiceUseCase(occurrenceRepo),
    occurrenceFinanceRead: new OccurrenceFinanceReadUseCase(new SupabaseOccurrenceFinanceReadAdapter(createScopedQuery)),
    occurrenceBankMatchRead: new OccurrenceBankMatchReadUseCase(new SupabaseOccurrenceBankMatchReadAdapter(createScopedQuery)),
    supplierCategoryHint: new SupplierCategoryHintUseCase(new SupabaseSupplierCategoryHintAdapter(createScopedQuery)),
    settleOccurrenceFromBank: new SettleOccurrenceFromBankUseCase(occurrenceRepo, bankMovementLinkRead, recurrenceRepo),
    reopenOccurrenceFromBank: new ReopenOccurrenceFromBankUseCase(occurrenceRepo, bankMovementLinkRead),
    settleRecurrenceFromBank: new SettleRecurrenceFromBankUseCase(recurrenceRepo, occurrenceRepo, bankMovementLinkRead),
    getRecurrenceForBankRule: new GetRecurrenceForBankRuleUseCase(recurrenceRepo),
    listPayeeRecurrencesForBank: new ListPayeeRecurrencesForBankUseCase(recurrenceRepo),
    createRecurrence: new CreateRecurrenceUseCase(recurrenceRepo, employeeDirectory),
    setOccurrenceForecasts: new SetOccurrenceForecastsUseCase(recurrenceRepo, occurrenceRepo),
  };
}
