import { ImportInvoiceFromEmailUseCase } from "./application/use-cases/import-invoice-from-email.use-case.js";
import type { ImportInvoiceFromEmailPort } from "./domain/ports/in/email-import.ports.js";
import type { ReopenInvoiceFromBankPort, SetInvoiceReconciliationStatusPort, SettleInvoiceFromBankPort } from "./domain/ports/in/bank-payment.ports.js";
import { SetInvoiceReconciliationStatusUseCase } from "./application/use-cases/set-invoice-reconciliation-status.use-case.js";
import { SupabaseInvoiceReconciliationStatusAdapter } from "./adapters/out/supabase-invoice-reconciliation-status.adapter.js";
import type { InvoiceFinanceReadPort } from "./domain/ports/in/finance-read.ports.js";
import type { InvoiceBankMatchReadPort } from "./domain/ports/in/bank-match-read.port.js";
import type { RecurrenceInvoiceReadPort } from "./domain/ports/in/recurrence-read.port.js";
import type { PayableInvoiceReadPort } from "./domain/ports/in/payable-read.port.js";
import type { SupplierInvoicesReadPort } from "./domain/ports/in/supplier-read.port.js";
import { SupplierInvoicesReadUseCase } from "./application/use-cases/supplier-invoices-read.use-case.js";
import { SupabaseSupplierInvoicesReadAdapter } from "./adapters/out/supabase-supplier-invoices-read.adapter.js";
import { PayableInvoiceReadUseCase } from "./application/use-cases/payable-invoice-read.use-case.js";
import { SupabasePayableInvoiceReadAdapter } from "./adapters/out/supabase-payable-invoice-read.adapter.js";
import { RecurrenceInvoiceReadUseCase } from "./application/use-cases/recurrence-invoice-read.use-case.js";
import { SupabaseRecurrenceInvoiceReadAdapter } from "./adapters/out/supabase-recurrence-invoice-read.adapter.js";
import { InvoiceBankMatchReadUseCase } from "./application/use-cases/invoice-bank-match-read.use-case.js";
import { SupabaseInvoiceBankMatchReadAdapter } from "./adapters/out/supabase-invoice-bank-match-read.adapter.js";
import { InvoiceFinanceReadUseCase } from "./application/use-cases/invoice-finance-read.use-case.js";
import { SupabaseInvoiceFinanceReadAdapter } from "./adapters/out/supabase-invoice-finance-read.adapter.js";
import { ReopenInvoiceFromBankUseCase, SettleInvoiceFromBankUseCase } from "./application/use-cases/invoice-bank-payment.use-cases.js";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import { SupabaseInvoiceRepository } from "./adapters/out/supabase-invoice.repository.js";
import { SupabaseInvoiceLineRepository } from "./adapters/out/supabase-invoice-line.repository.js";
import { SupabaseClassificationRuleRepository } from "./adapters/out/supabase-classification-rule.repository.js";
import { payableEntriesWriteAdapter } from "./adapters/out/payable-entries-write.adapter.js";
import type { InvoicePayablesPort } from "../payable-entries/domain/ports/in/invoice-payables.port.js";
import { SupabaseDocumentStorageAdapter } from "./adapters/out/supabase-document-storage.adapter.js";
import { PayableRecurrencesOccurrenceSyncAdapter } from "./adapters/out/payable-recurrences-occurrence-sync.adapter.js";
import { SupabaseSupplierHintAdapter } from "./adapters/out/supabase-supplier-hint.adapter.js";
import { FinancialBaseSupplierCreateAdapter } from "./adapters/out/financial-base-supplier-create.adapter.js";
import { StockPurchaseReviewDecisionAdapter } from "./adapters/out/stock-purchase-review-decision-adapter.js";
import { StockPurchaseReviewStatusReadAdapter } from "./adapters/out/stock-purchase-review-status-read.adapter.js";
import { StockPurchaseReviewDraftDeleteAdapter } from "./adapters/out/stock-purchase-review-draft-delete.adapter.js";
import { OpenAiExtractionAdapter } from "./adapters/out/openai-extraction.adapter.js";
import { GeminiExtractionAdapter } from "./adapters/out/gemini-extraction.adapter.js";
import { GeminiLineCategoryAdapter } from "./adapters/out/gemini-line-category.adapter.js";
import { invoiceAiConfig } from "./invoice-ai-config.js";
import { CreateInvoiceUseCase } from "./application/use-cases/create-invoice.use-case.js";
import { UpdateInvoiceUseCase } from "./application/use-cases/update-invoice.use-case.js";
import { MarkInvoicePaidUseCase } from "./application/use-cases/mark-invoice-paid.use-case.js";
import { SetInvoiceStatusUseCase } from "./application/use-cases/set-invoice-status.use-case.js";
import { AddInvoiceLineUseCase } from "./application/use-cases/add-invoice-line.use-case.js";
import { UpdateInvoiceLineUseCase } from "./application/use-cases/update-invoice-line.use-case.js";
import { DeleteInvoiceLineUseCase } from "./application/use-cases/delete-invoice-line.use-case.js";
import { ClassifyInvoiceLineUseCase } from "./application/use-cases/classify-invoice-line.use-case.js";
import { SetInvoiceLineDeductibilityOverrideUseCase } from "./application/use-cases/set-invoice-line-deductibility-override.use-case.js";
import { SuggestLineClassificationUseCase } from "./application/use-cases/suggest-line-classification.use-case.js";
import { ListInvoicesUseCase } from "./application/use-cases/list-invoices.use-case.js";
import { ListInvoiceLinesUseCase } from "./application/use-cases/list-invoice-lines.use-case.js";
import { GetInvoiceUseCase } from "./application/use-cases/get-invoice.use-case.js";
import { DeleteInvoiceUseCase } from "./application/use-cases/delete-invoice.use-case.js";
import { ImportInvoiceUseCase } from "./application/use-cases/import-invoice.use-case.js";
import { ReadPaymentDocumentUseCase } from "./application/use-cases/read-payment-document.use-case.js";
import { SupabaseAiBudgetAdapter } from "./adapters/out/supabase-ai-budget.adapter.js";
import { ImportInvoiceKeepingLinesUseCase } from "./application/use-cases/import-invoice-keeping-lines.use-case.js";
import { LinkObligationUseCase } from "./application/use-cases/link-obligation.use-case.js";
import { ImportInvoiceForStockUseCase } from "./application/use-cases/import-invoice-for-stock.use-case.js";
import { CreateObligationDraftUseCase } from "./application/use-cases/create-obligation-draft.use-case.js";
import { fileURLToPath } from "node:url";
import { IsolatedPdfContentReaderAdapter } from "./adapters/out/isolated-pdf-content-reader.adapter.js";
import { ZxingImageQrReaderAdapter } from "./adapters/out/zxing-image-qr-reader.adapter.js";
import { configureLocalZxingWasm } from "./adapters/out/zxing-wasm-location.js";
import { SupabaseObligationCandidatesAdapter } from "./adapters/out/supabase-obligation-candidates.adapter.js";
import { SupabaseInvoiceReadingWriteAdapter } from "./adapters/out/supabase-invoice-reading-write.adapter.js";
import { SupabaseConfirmedLineHistoryAdapter } from "./adapters/out/supabase-line-classification.adapters.js";
import {
  BankStatementsInvoiceLinksAdapter,
  BankStatementsReconciliationCleanupAdapter,
  FinancialBaseCategoryCatalogAdapter,
  FinancialBaseCategoryReaderAdapter,
  FinancialBaseOrganizationIdentityAdapter,
  FinancialBaseSupplierLookupAdapter,
  OwnersPayablesLedgerAdapter,
  PayableRecurrencesCategoryHintAdapter,
} from "./adapters/out/owner-lookups.adapters.js";
import type { InvoiceLookupsPort } from "../financial-base/domain/ports/in/invoice-lookups.port.js";
import type { InvoiceBankAccessPort } from "../bank-statements/domain/ports/in/invoice-bank-access.port.js";
import type { PayableInvoiceSupportPort } from "../payable-entries/domain/ports/in/invoice-support.port.js";
import type { SupplierCategoryHintPort } from "../payable-recurrences/domain/ports/in/supplier-category-hint.port.js";
import { OpenAiLineCategoryAdapter } from "./adapters/out/openai-line-category.adapter.js";
import { ClassifyInvoiceLinesUseCase } from "./application/use-cases/classify-invoice-lines.use-case.js";
import { MakroLayout } from "./domain/services/reading/makro-layout.js";
import { TaxCodeLinesLayout } from "./domain/services/reading/tax-code-lines-layout.js";
import { RateLinesLayout } from "./domain/services/reading/rate-lines-layout.js";
import { GenericQrLayout } from "./domain/services/reading/generic-qr-layout.js";
import { ConfirmImportedInvoiceUseCase } from "./application/use-cases/confirm-imported-invoice.use-case.js";
import { GetInvoiceAlertsUseCase } from "./application/use-cases/get-invoice-alerts.use-case.js";
import { ProcessDirectDebitsUseCase } from "./application/use-cases/process-direct-debits.use-case.js";
import { SetLineDetailModeUseCase } from "./application/use-cases/set-line-detail-mode.use-case.js";
import { ListPayableDuplicatesUseCase } from "./application/use-cases/list-payable-duplicates.use-case.js";
import { createInvoiceRouter } from "./adapters/in/invoice.controller.js";
import { StockPurchaseReviewRoutingAdapter } from "./adapters/out/stock-purchase-review-routing.adapter.js";
import { PayableRecurrencesLinkAdapter } from "./adapters/out/payable-recurrences-link.adapter.js";
import {
  ConfirmImportedInvoiceWithRecurrenceLink,
  CreateInvoiceWithRecurrenceLink,
  DeleteInvoiceWithRecurrenceRelease,
} from "./application/use-cases/recurrence-link.decorators.js";
import type { AutoLinkInvoicePort, ReleaseInvoiceLinksPort, SyncOccurrencePaymentFromInvoicePort } from "../payable-recurrences/domain/ports/in/invoice-link.ports.js";
import type { SuggestStockRoutingPort } from "../stock-purchase-review/domain/ports/in/suggest-stock-routing.port.js";
import { SupabaseInvoiceAuditAdapter } from "./adapters/out/supabase-invoice-audit.adapter.js";
import { randomUUID } from "node:crypto";
import { listOrganizations } from "../../infra/scoped-db/organization-listing.js";
import type { OrganizationId } from "../../kernel/organization-id.js";
import { SupabaseReceivedDocumentRepository } from "./adapters/out/supabase-received-document.repository.js";
import { SupabaseReadAttemptLogAdapter } from "./adapters/out/supabase-read-attempt-log.adapter.js";
import { SupabaseReceivedDocumentFileAdapter } from "./adapters/out/supabase-received-document-file.adapter.js";
import { ReadInvoiceLinesUseCase, ReadPendingLinesUseCase } from "./application/use-cases/read-invoice-lines.use-case.js";
import { SupabaseInvoiceLinesPendingAdapter } from "./adapters/out/supabase-invoice-lines-pending.adapter.js";
import { supplierNeedsLines } from "./domain/services/reading/supplier-lines-policy.js";
import { LineCategorySuggester } from "./application/use-cases/shared-line-categories.js";
import { SuggestDraftCategoriesUseCase } from "./application/use-cases/suggest-draft-categories.use-case.js";
import { ListReceivedDocumentsUseCase, ProcessReceivedDocumentsUseCase, ReadReceivedDocumentWithAiUseCase, CancelReceivedDocumentUseCase, RetryReceivedDocumentUseCase, SubmitReceivedDocumentsUseCase } from "./application/use-cases/received-documents.use-cases.js";
import { SupabaseInvoiceSettingsRepository } from "./adapters/out/supabase-invoice-settings.repository.js";
import { GetInvoiceHistoryUseCase, GetInvoiceSettingsUseCase, UpdateInvoiceSettingsUseCase } from "./application/use-cases/invoice-history-settings.use-cases.js";
import { SupabaseIdempotencyStore } from "../../infra/http/supabase-idempotency.store.js";
import { GetPayablesSummaryUseCase } from "./application/use-cases/get-payables-summary.use-case.js";
import { ListInvoiceAllocationsUseCase } from "./application/use-cases/list-invoice-allocations.use-case.js";
import { SaveInvoiceDraftUseCase } from "./application/use-cases/save-invoice-draft.use-case.js";
import { ReplaceInvoiceAllocationsUseCase } from "./application/use-cases/replace-invoice-allocations.use-case.js";
import { SupabaseInvoiceAllocationRepository } from "./adapters/out/supabase-invoice-allocation.repository.js";
import { SupabaseInvoiceAmountsWriteAdapter } from "./adapters/out/supabase-invoice-amounts-write.adapter.js";
import { FiscalDocumentsIdentityAdapter } from "./adapters/out/fiscal-documents-identity.adapter.js";
import type { FiscalDocumentsPort } from "../fiscal-documents/domain/ports/in/fiscal-documents.ports.js";
import type { CreateSupplierPort, UpdateSupplierPort } from "../financial-base/domain/ports/in/supplier.ports.js";
import { FillSupplierLogosUseCase } from "./application/use-cases/fill-supplier-logos.use-case.js";
import { SupabaseInvoiceAttachmentReadAdapter, SupabaseSupplierInvoiceAttachmentsAdapter } from "./adapters/out/supabase-supplier-logo.adapters.js";
import { FinancialBaseSupplierLogoAdapter } from "./adapters/out/financial-base-supplier-logo.adapter.js";
import type {
  RecordInvoiceFinalizedForStockPort,
  GetStockPurchaseReviewStatusPort,
  DeleteDraftStockPurchaseReviewPort,
} from "../stock-purchase-review/domain/ports/in/stock-purchase-review.ports.js";
import type { ProcessDirectDebitsPort, ListInvoicesPort, ListInvoiceLinesPort, GetInvoicePort, GetInvoiceAlertsPort, MarkInvoicePaidPort } from "./domain/ports/in/invoice.ports.js";
import type { Router } from "express";

/**
 * Faturas do fornecedor (totais, lista, linhas compradas, planeamento) para a financial-base (F6b-8). À parte do
 * módulo porque a financial-base é criada antes deste no `server.ts`.
 */
export function createSupplierInvoicesRead(): SupplierInvoicesReadPort {
  return new SupplierInvoicesReadUseCase(new SupabaseSupplierInvoicesReadAdapter(createScopedQuery));
}

/**
 * Faturas para o módulo payable-recurrences (F6b-5). À parte do módulo porque as Recorrências são criadas
 * antes das faturas no `server.ts` (o módulo das faturas recebe portas delas).
 */
export function createRecurrenceInvoiceRead(): RecurrenceInvoiceReadPort {
  return new RecurrenceInvoiceReadUseCase(new SupabaseRecurrenceInvoiceReadAdapter(createScopedQuery));
}

export interface InvoicesModule {
  router: Router;
  processDirectDebits: ProcessDirectDebitsPort;
  /** Módulo Contabilidade (D10) — lê faturas/notas de crédito já existentes, nunca duplica o CRUD. */
  listInvoices: ListInvoicesPort;
  listInvoiceLines: ListInvoiceLinesPort;
  /** Módulo Stock — Compra por rever (D10): revalidação antes de confirmar e varredura de recuperação. */
  getInvoice: GetInvoicePort;
  /** Módulo cash-flow (D10): faturas por rever no painel «Para tratar». */
  getInvoiceAlerts: GetInvoiceAlertsPort;
  /** Módulo bank-statements: fatura conciliada por inteiro → paga (conta a pagar e ocorrência acompanham); anulada → reabre. */
  settleInvoiceFromBank: SettleInvoiceFromBankPort;
  /** Módulo payable-entries: pagar a conta a pagar paga a fatura por aqui (nunca pela tabela). */
  markInvoicePaid: MarkInvoicePaidPort;
  reopenInvoiceFromBank: ReopenInvoiceFromBankPort;
  /** Módulo bank-statements: estado de conciliação pelas ligações reais (F6b — só este módulo escreve na tabela). */
  setInvoiceReconciliationStatus: SetInvoiceReconciliationStatusPort;
  /** Módulo cash-flow: categoria, faturas por pagar e IVA médio para o Fluxo de caixa / DRE (F6b-3). */
  invoiceFinanceRead: InvoiceFinanceReadPort;
  /** Módulo bank-statements: faturas candidatas, por id, por fornecedor, a confirmar no banco e para a reparação (F6b-4). */
  invoiceBankMatchRead: InvoiceBankMatchReadPort;
  /** Módulo payable-entries: fatura ligada a uma conta a pagar, ao pagá-la (F6b-7). */
  payableInvoiceRead: PayableInvoiceReadPort;
  /** Módulo invoice-email-intake: PDF recebido por email → mesmo import (rascunho «Por rever» ou Compras por rever). */
  importInvoiceFromEmail: ImportInvoiceFromEmailPort;
  /** Fase 3 (cron em server.ts): lê o que ficou por ler na fila de documentos de todas as organizações. */
  retryReceivedDocuments: () => Promise<void>;
}

/**
 * Composition root do módulo invoices.
 *
 * Segue D2: os adapters de saída não guardam um `SupabaseClient` — recebem o
 * factory `createScopedQuery` injectado aqui e constroem um `ScopedQuery`
 * escopado por chamada. A organização já não é resolvida por nenhuma
 * constante fixa deste módulo — chega como parâmetro explícito em cada
 * porta, vinda do `orgId` da claim verificada (`req.auth.orgId`) nos
 * caminhos autenticados; o cron de débitos diretos passa o
 * `UNATTENDED_SCOPE` (`src/infra/scoped-db/unattended-scope.ts`, D6) porque
 * não tem pedido nenhum.
 */
export function createInvoicesModule(
  createSupplierPort: CreateSupplierPort,
  recordInvoiceFinalizedForStock: RecordInvoiceFinalizedForStockPort,
  getStockPurchaseReviewStatus: GetStockPurchaseReviewStatusPort,
  deleteDraftStockPurchaseReview: DeleteDraftStockPurchaseReviewPort,
  fiscalDocuments: FiscalDocumentsPort,
  suggestStockRouting: SuggestStockRoutingPort,
  updateSupplierPort: UpdateSupplierPort,
  recurrenceLinks: { autoLinkInvoice: AutoLinkInvoicePort; releaseInvoiceLinks: ReleaseInvoiceLinksPort; syncOccurrencePayment: SyncOccurrencePaymentFromInvoicePort },
  invoicePayables: InvoicePayablesPort,
  /**
   * Dados de outros módulos pelas portas dos donos (F6b-6): subcategorias, fornecedores e organização
   * (financial-base), banco (bank-statements; também a limpeza das ligações ao apagar), contas a pagar
   * (payable-entries) e sugestão de categoria pelas recorrências (payable-recurrences).
   */
  owners: { lookups: InvoiceLookupsPort; bank: InvoiceBankAccessPort; payables: PayableInvoiceSupportPort; recurrenceHint: SupplierCategoryHintPort },
): InvoicesModule {
  const ai = invoiceAiConfig(process.env);

  const invoiceRepo = new SupabaseInvoiceRepository(createScopedQuery);
  const lineRepo = new SupabaseInvoiceLineRepository(createScopedQuery);
  const ruleRepo = new SupabaseClassificationRuleRepository(createScopedQuery);
  const categoryReader = new FinancialBaseCategoryReaderAdapter(owners.lookups);
  const payableWrite = payableEntriesWriteAdapter(invoicePayables);
  const occurrenceSync = new PayableRecurrencesOccurrenceSyncAdapter(recurrenceLinks.syncOccurrencePayment);
  const storage = new SupabaseDocumentStorageAdapter();
  const reconciliationCleanup = new BankStatementsReconciliationCleanupAdapter(owners.bank);
  const supplierLookup = new FinancialBaseSupplierLookupAdapter(owners.lookups);
  const supplierHint = new SupabaseSupplierHintAdapter(createScopedQuery, owners.lookups);
  const organizationIdentityRead = new FinancialBaseOrganizationIdentityAdapter(owners.lookups);
  const supplierCreate = new FinancialBaseSupplierCreateAdapter(createSupplierPort);
  const stockDecisionNotify = new StockPurchaseReviewDecisionAdapter(recordInvoiceFinalizedForStock);
  const stockReviewStatusRead = new StockPurchaseReviewStatusReadAdapter(getStockPurchaseReviewStatus);
  const stockReviewDraftDelete = new StockPurchaseReviewDraftDeleteAdapter(deleteDraftStockPurchaseReview);
  // QR das fotografias: WebAssembly do pacote instalado, nunca de uma CDN.
  configureLocalZxingWasm();
  // O PDF é lido num processo filho (pdf-reader.worker.js): um PDF que bloqueie ou esgote a memória não derruba o servidor.
  const pdfReader = new IsolatedPdfContentReaderAdapter({
    workerPath: fileURLToPath(new URL("./adapters/out/pdf-reader.worker.js", import.meta.url)),
  });
  // As páginas para a IA também são convertidas no processo filho (até 6 páginas, 40 s).
  const pageRenderer = new IsolatedPdfContentReaderAdapter({
    workerPath: fileURLToPath(new URL("./adapters/out/pdf-reader.worker.js", import.meta.url)),
    timeoutMs: 40_000,
  });
  const renderForAi = (buffer: Buffer) => pageRenderer.renderPages(buffer, 2, 6);
  const aiExtraction =
    ai.provider === "gemini" ? new GeminiExtractionAdapter(ai.apiKey, ai.model, renderForAi) : new OpenAiExtractionAdapter(ai.apiKey, renderForAi);
  const readPaymentDocument = new ReadPaymentDocumentUseCase(pdfReader, new SupabaseObligationCandidatesAdapter(createScopedQuery, owners.payables), supplierLookup, organizationIdentityRead);
  const fiscal = new FiscalDocumentsIdentityAdapter(fiscalDocuments);
  const amountsWrite = new SupabaseInvoiceAmountsWriteAdapter(createScopedQuery);
  const allocationRepo = new SupabaseInvoiceAllocationRepository(createScopedQuery);
  const audit = new SupabaseInvoiceAuditAdapter(createScopedQuery);
  const stockRouting = new StockPurchaseReviewRoutingAdapter(suggestStockRouting);
  const recurrenceLink = new PayableRecurrencesLinkAdapter(recurrenceLinks.autoLinkInvoice, recurrenceLinks.releaseInvoiceLinks);
  const idempotencyStore = new SupabaseIdempotencyStore(createScopedQuery);
  // Orçamento diário de IA por organização (AI_DAILY_LIMIT_PER_ORG, omissão 300 chamadas/dia).
  const aiBudget = new SupabaseAiBudgetAdapter(createScopedQuery, aiDailyLimit());
  // F3c: linhas já em Compras por rever ficam protegidas ao guardar/confirmar no Financeiro.
  const stockLines = { statusRead: stockReviewStatusRead, draftDelete: stockReviewDraftDelete };
  // Logótipo do fornecedor a partir das faturas: ao confirmar e no preenchimento da lista de fornecedores.
  const supplierLogos = new FillSupplierLogosUseCase(
    supplierLookup,
    new SupabaseSupplierInvoiceAttachmentsAdapter(createScopedQuery),
    new SupabaseInvoiceAttachmentReadAdapter(),
    pdfReader,
    storage,
    new FinancialBaseSupplierLogoAdapter(updateSupplierPort),
  );

  const processDirectDebits = new ProcessDirectDebitsUseCase(invoiceRepo, payableWrite, occurrenceSync);
  const payablesLedger = new OwnersPayablesLedgerAdapter(owners.payables, owners.bank);
  const listInvoices = new ListInvoicesUseCase(invoiceRepo, categoryReader, allocationRepo, lineRepo, { ledger: payablesLedger, organization: organizationIdentityRead });
  const listInvoiceLines = new ListInvoiceLinesUseCase(lineRepo, invoiceRepo);
  const getInvoice = new GetInvoiceUseCase(invoiceRepo, lineRepo, categoryReader, allocationRepo, amountsWrite);
  const getInvoiceAlerts = new GetInvoiceAlertsUseCase(invoiceRepo);

  // Leitor inteligente (E3): QR + texto do PDF antes da IA; categoria sugerida por linha
  // (IA só no que as regras não resolvem; INVOICE_LINE_AI=off desliga essa parte).
  // Categoria sugerida por linha: a mesma na importação e em «Ler linhas».
  const classifyLines = new ClassifyInvoiceLinesUseCase(
    new FinancialBaseCategoryCatalogAdapter(owners.lookups),
    new SupabaseConfirmedLineHistoryAdapter(createScopedQuery),
    process.env.INVOICE_LINE_AI === "off"
      ? null
      : ai.provider === "gemini"
        ? new GeminiLineCategoryAdapter(ai.apiKey, ai.model)
        : new OpenAiLineCategoryAdapter(ai.apiKey, process.env.OPENAI_MODEL_TEXT ?? "gpt-4o-mini"),
    aiBudget,
  );
  const recurrenceCategoryHint = new PayableRecurrencesCategoryHintAdapter(owners.recurrenceHint);
  const linesPending = new SupabaseInvoiceLinesPendingAdapter(createScopedQuery);
  // Histórico do fornecedor: as categorias de cada fatura confirmada (das linhas, ou a da fatura sem linhas).
  const supplierCategoryHistory = async (org: OrganizationId, supplierId: string) => {
    const confirmed = (await invoiceRepo.findAll(org, { supplierId })).filter((i) => i.status === "pending" || i.status === "paid" || i.status === "overdue").slice(-50);
    const lines = confirmed.length ? await lineRepo.findByInvoiceIds(org, confirmed.map((i) => i.id)) : [];
    return confirmed.map((i) => {
      const own = [...new Set(lines.filter((l) => l.invoiceId === i.id && l.costCenterCategoryId).map((l) => l.costCenterCategoryId!))];
      return { categoryIds: own.length ? own : i.costCenterCategoryId ? [i.costCenterCategoryId] : [] };
    });
  };
  const importInvoice = new ImportInvoiceUseCase(invoiceRepo, storage, aiExtraction, supplierLookup, supplierHint, organizationIdentityRead, fiscal, {
    pdf: pdfReader,
    // Layouts específicos primeiro; o genérico serve qualquer fatura com QR fiscal (só se reconciliar).
    // Linhas com código de IVA no fim (ex.: documento de pagamento das águas, 2 faturas fiscais) antes do genérico.
    layouts: [new MakroLayout(), new TaxCodeLinesLayout(), new RateLinesLayout(), new GenericQrLayout()],
    readingWrite: new SupabaseInvoiceReadingWriteAdapter(createScopedQuery),
    classifyLines,
    aiBudget,
    recurrenceCategoryHint,
    // As linhas fazem falta aos fornecedores que vão ao Stock (decisão A, 2026-12-05) e, pelo histórico do
    // fornecedor nesta empresa, aos novos e aos de categorias variadas (2026-12-06).
    linesNeeded: async (org, supplier) =>
      (await stockRouting.suggest(org, { supplierId: supplier.id, locationId: supplier.defaultLocationId ?? null, categoryIds: supplier.defaultCostCenterCategoryId ? [supplier.defaultCostCenterCategoryId] : [] })).send === true ||
      supplierNeedsLines(await supplierCategoryHistory(org, supplier.id)),
    linesPending,
    imageQr: new ZxingImageQrReaderAdapter(),
  });
  const saveInvoiceDraft = new SaveInvoiceDraftUseCase(invoiceRepo, lineRepo, amountsWrite, categoryReader, allocationRepo, audit, stockLines);

  const importInvoiceKeepingLines = new ImportInvoiceKeepingLinesUseCase(importInvoice, saveInvoiceDraft, invoiceRepo);
  const importInvoiceForStock = new ImportInvoiceForStockUseCase(importInvoice, saveInvoiceDraft, invoiceRepo, lineRepo, storage, stockReviewStatusRead, stockDecisionNotify, fiscal, supplierLookup);

  // Um só caminho para pagar à mão (ADR-0047): o router e o módulo payable-entries usam esta instância.
  const markInvoicePaid = new MarkInvoicePaidUseCase(invoiceRepo, payableWrite, occurrenceSync, payablesLedger, audit);
  const invoiceSettings = new SupabaseInvoiceSettingsRepository(createScopedQuery);
  const confirmImportedInvoice = new ConfirmImportedInvoiceWithRecurrenceLink(
    new ConfirmImportedInvoiceUseCase(invoiceRepo, lineRepo, payableWrite, supplierCreate, supplierHint, stockDecisionNotify, fiscal, supplierLookup, amountsWrite, audit, stockRouting, categoryReader, allocationRepo, stockLines, supplierLogos),
    recurrenceLink,
  );
  const importInvoiceFromEmail = new ImportInvoiceFromEmailUseCase(importInvoiceKeepingLines, invoiceRepo, readPaymentDocument, importInvoiceForStock);

  // Fase 3 (B1): fila de documentos recebidos — lida em segundo plano (depois do upload e pelo cron).
  const categorySuggester = new LineCategorySuggester(classifyLines, recurrenceCategoryHint);
  const readInvoiceLines = new ReadInvoiceLinesUseCase(
    invoiceRepo,
    storage,
    aiExtraction,
    saveInvoiceDraft,
    aiBudget,
    { pdf: pdfReader, layouts: [new MakroLayout(), new TaxCodeLinesLayout(), new RateLinesLayout(), new GenericQrLayout()] },
    { suggester: categorySuggester, suppliers: supplierLookup },
  );
  const readPendingLines = new ReadPendingLinesUseCase(linesPending, lineRepo, readInvoiceLines);
  const deleteInvoice = new DeleteInvoiceWithRecurrenceRelease(
    new DeleteInvoiceUseCase(invoiceRepo, lineRepo, storage, payableWrite, reconciliationCleanup, stockReviewStatusRead, stockReviewDraftDelete, fiscal, audit),
    recurrenceLink,
    async (org, id) => (await invoiceRepo.findById(org, id))?.paymentGroupId ?? null,
  );
  const receivedRepo = new SupabaseReceivedDocumentRepository(createScopedQuery);
  const receivedFiles = new SupabaseReceivedDocumentFileAdapter();
  const processReceived = new ProcessReceivedDocumentsUseCase(
    receivedRepo,
    receivedFiles,
    importInvoiceFromEmail,
    { settings: invoiceSettings, invoiceRepo, lineRepo, confirm: confirmImportedInvoice },
    (m) => console.error(m),
    {
      timings: new SupabaseReadAttemptLogAdapter(createScopedQuery),
      pendingLines: { list: (org, limit) => linesPending.listPending(org, limit), read: (org, id) => readPendingLines.execute(org, id) },
      // Leitura cancelada na fila (2026-12-14): apaga o rascunho que ela criou — só se ainda for rascunho.
      discardDraft: {
        discard: async (org, id) => {
          const status = (await invoiceRepo.findById(org, id))?.status;
          if (status !== "draft_ai" && status !== "pending_review") return;
          await deleteInvoice.execute({ organizationId: org, id, actor: "sistema", reason: "Leitura cancelada na fila de documentos" });
        },
      },
    },
  );
  // Uma leitura da fila de cada vez por empresa neste processo. O «cadeado» tem validade: se uma ronda
  // ficar presa mais de 5 min, a seguinte avança na mesma (cada documento é reservado na base de dados,
  // por isso nunca é lido duas vezes ao mesmo tempo).
  const readingOrgs = new Map<string, number>();
  const LOCK_MAX_MS = 5 * 60_000;
  const processOrg = async (org: OrganizationId) => {
    const since = readingOrgs.get(org);
    if (since !== undefined && Date.now() - since < LOCK_MAX_MS) return;
    if (since !== undefined) console.error(`[faturas-fila] ronda anterior presa há ${Math.round((Date.now() - since) / 1000)} s — a avançar`);
    const mine = Date.now();
    readingOrgs.set(org, mine);
    try {
      // Até esvaziar o que está pronto a ler (lotes de 20).
      for (let round = 0; round < 10; round += 1) {
        const r = await processReceived.execute({ organizationId: org });
        if (r.processed === 0) break;
      }
    } catch (e) {
      console.error("[faturas-fila] leitura falhou:", e instanceof Error ? e.message : e);
    } finally {
      if (readingOrgs.get(org) === mine) readingOrgs.delete(org);
    }
  };
  const router = createInvoiceRouter({
    readInvoiceLines,
    suggestDraftCategories: new SuggestDraftCategoriesUseCase(invoiceRepo, lineRepo, supplierLookup, categorySuggester),
    receivedDocuments: {
      submit: new SubmitReceivedDocumentsUseCase(receivedRepo, receivedFiles, () => randomUUID()),
      list: new ListReceivedDocumentsUseCase(receivedRepo, linesPending),
      retry: new RetryReceivedDocumentUseCase(receivedRepo),
      cancel: new CancelReceivedDocumentUseCase(receivedRepo, receivedFiles, (m) => console.error(m)),
      readWithAi: new ReadReceivedDocumentWithAiUseCase(receivedRepo),
      processLater: (org) => void setImmediate(() => void processOrg(org)),
    },
    getInvoiceHistory: new GetInvoiceHistoryUseCase(invoiceRepo, audit, new BankStatementsInvoiceLinksAdapter(owners.bank)),
    getInvoiceSettings: new GetInvoiceSettingsUseCase(invoiceSettings),
    updateInvoiceSettings: new UpdateInvoiceSettingsUseCase(invoiceSettings),
    listPayableDuplicates: new ListPayableDuplicatesUseCase(payableWrite),
    listInvoiceAllocations: new ListInvoiceAllocationsUseCase(allocationRepo, invoiceRepo),
    getPayablesSummary: new GetPayablesSummaryUseCase(invoiceRepo, lineRepo, allocationRepo, payablesLedger, organizationIdentityRead),
    saveInvoiceDraft,
    replaceInvoiceAllocations: new ReplaceInvoiceAllocationsUseCase(invoiceRepo, categoryReader, allocationRepo, audit),
    suggestStockRouting: stockRouting,
    createInvoice: new CreateInvoiceWithRecurrenceLink(
      new CreateInvoiceUseCase(invoiceRepo, lineRepo, payableWrite, stockDecisionNotify, fiscal, supplierLookup, amountsWrite, audit, stockRouting, categoryReader, allocationRepo),
      recurrenceLink,
    ),
    updateInvoice: new UpdateInvoiceUseCase(invoiceRepo, lineRepo, payableWrite, reconciliationCleanup, stockReviewStatusRead, stockReviewDraftDelete, fiscal, supplierLookup, audit, allocationRepo),
    markInvoicePaid,
    setInvoiceStatus: new SetInvoiceStatusUseCase(invoiceRepo, payableWrite, occurrenceSync),
    setLineDetailMode: new SetLineDetailModeUseCase(invoiceRepo),
    addInvoiceLine: new AddInvoiceLineUseCase(invoiceRepo, lineRepo, stockLines),
    updateInvoiceLine: new UpdateInvoiceLineUseCase(invoiceRepo, lineRepo),
    deleteInvoiceLine: new DeleteInvoiceLineUseCase(invoiceRepo, lineRepo, stockLines),
    classifyInvoiceLine: new ClassifyInvoiceLineUseCase(invoiceRepo, lineRepo, ruleRepo, categoryReader),
    setInvoiceLineDeductibilityOverride: new SetInvoiceLineDeductibilityOverrideUseCase(lineRepo),
    listInvoices,
    listInvoiceLines,
    getInvoice,
    deleteInvoice,
    suggestLineClassification: new SuggestLineClassificationUseCase(ruleRepo),
    importInvoice,
    importInvoiceKeepingLines,
    fillSupplierLogos: supplierLogos,
    importInvoiceForStock,
    readPaymentDocument,
    createObligationDraft: new CreateObligationDraftUseCase(readPaymentDocument, storage, invoiceRepo, supplierLookup),
    linkObligation: new LinkObligationUseCase(readPaymentDocument, invoiceRepo, storage, audit),
    confirmImportedInvoice,
    getInvoiceAlerts,
    processDirectDebits,
  }, idempotencyStore);

  return {
    markInvoicePaid,
    router,
    processDirectDebits,
    listInvoices,
    listInvoiceLines,
    getInvoice,
    getInvoiceAlerts,
    settleInvoiceFromBank: new SettleInvoiceFromBankUseCase(invoiceRepo, payableWrite, occurrenceSync),
    reopenInvoiceFromBank: new ReopenInvoiceFromBankUseCase(invoiceRepo, payableWrite, occurrenceSync),
    setInvoiceReconciliationStatus: new SetInvoiceReconciliationStatusUseCase(new SupabaseInvoiceReconciliationStatusAdapter(createScopedQuery)),
    invoiceFinanceRead: new InvoiceFinanceReadUseCase(new SupabaseInvoiceFinanceReadAdapter(createScopedQuery)),
    invoiceBankMatchRead: new InvoiceBankMatchReadUseCase(new SupabaseInvoiceBankMatchReadAdapter(createScopedQuery)),
    payableInvoiceRead: new PayableInvoiceReadUseCase(new SupabasePayableInvoiceReadAdapter(createScopedQuery)),
    importInvoiceFromEmail,
    async retryReceivedDocuments() {
      for (const org of await listOrganizations()) await processOrg(org.organizationId);
    },
  };
}

/** Limite diário de chamadas à IA por organização (todas as funcionalidades). */
function aiDailyLimit(): number {
  const n = Number(process.env.AI_DAILY_LIMIT_PER_ORG);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 300;
}
