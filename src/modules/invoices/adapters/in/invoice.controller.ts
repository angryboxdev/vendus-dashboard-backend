import { Router, type Response } from "express";
import multer from "multer";
import { idempotency, type IdempotencyStore } from "../../../../infra/http/idempotency.js";
import type {
  AllocationCommand,
  CreateInvoicePort,
  UpdateInvoicePort,
  MarkInvoicePaidPort,
  SetInvoiceStatusPort,
  AddInvoiceLinePort,
  ClassifyInvoiceLinePort,
  UpdateInvoiceLinePort,
  DeleteInvoiceLinePort,
  ListInvoicesPort,
  ListInvoiceLinesPort,
  GetInvoicePort,
  DeleteInvoicePort,
  SuggestLineClassificationPort,
  ImportInvoicePort,
  ConfirmImportedInvoicePort,
  GetInvoiceAlertsPort,
  ProcessDirectDebitsPort,
  SetLineDetailModePort,
  SetInvoiceLineDeductibilityOverridePort,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceStatus, InvoiceLineType, LineDetailMode } from "../../domain/entities/invoice.js";
import { checkIncomingFile, INCOMING_REJECTION_MESSAGE } from "../../domain/entities/received-document.js";
import { CannotReadLinesError, ReceivedDocumentNotCancellableError, ReceivedDocumentNotRetryableError, InvalidInvoiceSettingsError, InvalidManualPaymentError,
  PaidStatusRequiresPaymentError, InvoicePaidByBankError,
  InvoiceNotFoundError,
  InvoiceLineNotFoundError,
  InvoiceAlreadyCancelledError,
  DuplicateInvoiceError,
  FiscalIdentityConflictError,
  InvoicePayableSettledError,
  InvoiceVersionConflictError,
  StockDecisionRequiredError,
  AllocationsNotReconciledError,
  InvoiceNotDraftError,
  InvoiceAmountsNotReconciledError,
  LineDetailModeError,
  LinesTotalMismatchError,
  InvoiceLinesLockedByAppliedStockReviewError,
  StockReviewRemovalConfirmationRequiredError,
  InvoiceAlreadyInStockError,
  AiBudgetExceededError,
  AiReadingFailedError,
  NothingReadError,
  OwnCompanyDocumentError,
  ProtectedPdfError,
  ObligationLinkMismatchError,
  InvoiceAlreadyInStockReviewError,
  InvoiceDraftInFinanceError,
  InvoiceExistsNotRoutedError,
  StockImportNoLinesError,
  NotAFiscalInvoiceError,
  NotAPaymentDocumentError,
  ObligationAlreadyRegisteredError,
} from "../../domain/errors.js";

interface InvoicePorts {
  /** Relatório de integridade: faturas com mais de uma conta a pagar ativa. */
  listPayableDuplicates: { execute(org: import("../../../../kernel/organization-id.js").OrganizationId): Promise<unknown> };
  /** «Enviar para Stock» sugerido (F2 §2.1). */
  suggestStockRouting: import("../../domain/ports/out/stock-routing.port.js").StockRoutingPort;
  /** F2 §2.2: feed «Por valores», guardar rascunho, repartição de fatura lançada. */
  listInvoiceAllocations: { execute(org: import("../../../../kernel/organization-id.js").OrganizationId): Promise<unknown> };
  saveInvoiceDraft: { execute(c: Parameters<ConfirmImportedInvoicePort["execute"]>[0]): Promise<unknown> };
  replaceInvoiceAllocations: { execute(c: { organizationId: import("../../../../kernel/organization-id.js").OrganizationId; id: string; allocations: AllocationCommand[]; expectedVersion?: number; actor?: string; reason?: string }): Promise<unknown> };
  /** F2 §2.3: «Total a pagar | Em atraso» (saldo aberto do razão). */
  getPayablesSummary: { execute(org: import("../../../../kernel/organization-id.js").OrganizationId, filter: { search?: string; from?: string; to?: string; supplierId?: string; locationId?: string; currency?: string }): Promise<unknown> };
  createInvoice: CreateInvoicePort;
  updateInvoice: UpdateInvoicePort;
  markInvoicePaid: MarkInvoicePaidPort;
  setInvoiceStatus: SetInvoiceStatusPort;
  setLineDetailMode: SetLineDetailModePort;
  addInvoiceLine: AddInvoiceLinePort;
  classifyInvoiceLine: ClassifyInvoiceLinePort;
  setInvoiceLineDeductibilityOverride: SetInvoiceLineDeductibilityOverridePort;
  updateInvoiceLine: UpdateInvoiceLinePort;
  deleteInvoiceLine: DeleteInvoiceLinePort;
  listInvoices: ListInvoicesPort;
  listInvoiceLines: ListInvoiceLinesPort;
  getInvoice: GetInvoicePort;
  deleteInvoice: DeleteInvoicePort;
  suggestLineClassification: SuggestLineClassificationPort;
  importInvoice: ImportInvoicePort;
  /** Documentos de cobrança AT/SS: lidos antes do import de faturas (sem IA, sem gravar nada). */
  readPaymentDocument?: import("../../domain/ports/in/payment-document.ports.js").ReadPaymentDocumentPort;
  /** E3b-2: rascunho de obrigação (Finanças/Segurança Social) a partir do documento de cobrança. */
  createObligationDraft?: import("../../domain/ports/in/payment-document.ports.js").CreateObligationDraftPort;
  /** E4: importação em lote — as linhas lidas ficam gravadas no rascunho. */
  importInvoiceKeepingLines?: import("../../domain/ports/in/invoice.ports.js").ImportInvoicePort;
  /** Ligar um documento de cobrança a um registo existente. */
  linkObligation?: import("../../domain/ports/in/payment-document.ports.js").LinkObligationPort;
  /** F3c: importar a fatura diretamente no Stock. */
  importInvoiceForStock?: import("../../domain/ports/in/invoice.ports.js").ImportInvoiceForStockPort;
  /** Logótipos dos fornecedores a partir das faturas (lista de fornecedores). */
  fillSupplierLogos?: import("../../domain/ports/in/supplier-logo.ports.js").FillSupplierLogosPort;
  confirmImportedInvoice: ConfirmImportedInvoicePort;
  getInvoiceAlerts: GetInvoiceAlertsPort;
  processDirectDebits: ProcessDirectDebitsPort;
  /** Fase 3 (B1): fila de documentos recebidos. */
  receivedDocuments?: {
    submit: import("../../application/use-cases/received-documents.use-cases.js").SubmitReceivedDocumentsUseCase;
    list: import("../../application/use-cases/received-documents.use-cases.js").ListReceivedDocumentsUseCase;
    retry: import("../../application/use-cases/received-documents.use-cases.js").RetryReceivedDocumentUseCase;
    cancel: import("../../application/use-cases/received-documents.use-cases.js").CancelReceivedDocumentUseCase;
    readWithAi: import("../../application/use-cases/received-documents.use-cases.js").ReadReceivedDocumentWithAiUseCase;
    /** Lê a fila desta organização em segundo plano (depois de responder). */
    processLater: (org: import("../../../../kernel/organization-id.js").OrganizationId) => void;
  };
  /** «Ler linhas» (decisão A, 2026-12-05). */
  readInvoiceLines?: import("../../application/use-cases/read-invoice-lines.use-case.js").ReadInvoiceLinesUseCase;
  suggestDraftCategories?: Pick<import("../../application/use-cases/suggest-draft-categories.use-case.js").SuggestDraftCategoriesUseCase, "execute">;
  /** Fase 2 (B5): histórico da fatura. */
  getInvoiceHistory?: import("../../domain/ports/in/invoice.ports.js").GetInvoiceHistoryPort;
  /** Fase 2 (B6): Configurações › Faturas. */
  getInvoiceSettings?: import("../../domain/ports/in/invoice.ports.js").GetInvoiceSettingsPort;
  updateInvoiceSettings?: import("../../domain/ports/in/invoice.ports.js").UpdateInvoiceSettingsPort;
}

function handleError(res: import("express").Response, err: unknown): void {
  if (err instanceof CannotReadLinesError) {
    res.status(409).json({ error: err.message, code: "cannot_read_lines" });
    return;
  }
  if (err instanceof ReceivedDocumentNotCancellableError) {
    res.status(409).json({ error: err.message, code: "not_cancellable" });
    return;
  }
  if (err instanceof ReceivedDocumentNotRetryableError) {
    res.status(409).json({ error: err.message, code: "not_retryable" });
    return;
  }
  if (err instanceof InvalidInvoiceSettingsError) {
    res.status(400).json({ error: err.message, code: "invalid_invoice_settings" });
    return;
  }
  if (err instanceof InvalidManualPaymentError) {
    res.status(400).json({ error: err.message, code: "invalid_manual_payment" });
    return;
  }
  if (err instanceof PaidStatusRequiresPaymentError) {
    res.status(400).json({ error: err.message, code: "paid_requires_payment" });
    return;
  }
  if (err instanceof InvoicePaidByBankError) {
    res.status(409).json({ error: err.message, code: "paid_by_bank" });
    return;
  }
  if (err instanceof InvoiceNotFoundError || err instanceof InvoiceLineNotFoundError) {
    res.status(404).json({ error: (err as Error).message });
    return;
  }
  if (err instanceof InvoiceAlreadyCancelledError || err instanceof DuplicateInvoiceError || err instanceof InvoiceLinesLockedByAppliedStockReviewError) {
    res.status(409).json({ error: (err as Error).message });
    return;
  }
  if (err instanceof InvoiceAmountsNotReconciledError) {
    res.status(422).json({ error: err.message, code: "amounts_not_reconciled", ...err.details });
    return;
  }
  if (err instanceof AllocationsNotReconciledError) {
    res.status(422).json({ error: err.message, code: "allocations_not_reconciled", ...err.details });
    return;
  }
  if (err instanceof InvoiceNotDraftError) {
    res.status(409).json({ error: err.message, code: "not_draft" });
    return;
  }
  if (err instanceof StockDecisionRequiredError) {
    res.status(422).json({ error: err.message, code: `stock_${err.code}` });
    return;
  }
  if (err instanceof InvoiceVersionConflictError) {
    res.status(409).json({ error: err.message, code: "version_conflict", currentVersion: err.currentVersion });
    return;
  }
  if (err instanceof InvoicePayableSettledError) {
    res.status(409).json({ error: err.message, code: "payable_settled" });
    return;
  }
  if (err instanceof FiscalIdentityConflictError) {
    res.status(409).json({ error: err.message, code: err.code, ...err.details });
    return;
  }
  if (err instanceof ObligationLinkMismatchError) {
    res.status(422).json({ error: err.message, code: "obligation_link_mismatch" });
    return;
  }
  if (err instanceof AiBudgetExceededError) {
    res.status(429).json({ error: err.message, code: "ai_budget_exceeded", limit: err.limit });
    return;
  }
  if (err instanceof AiReadingFailedError) {
    res.status(502).json({ error: err.message, code: "ai_failed", reason: err.reason });
    return;
  }
  if (err instanceof NothingReadError) {
    res.status(422).json({ error: err.message, code: "nothing_read" });
    return;
  }
  if (err instanceof OwnCompanyDocumentError) {
    res.status(422).json({ error: err.message, code: "own_company_document" });
    return;
  }
  if (err instanceof ProtectedPdfError) {
    res.status(422).json({ error: err.message, code: "protected_pdf" });
    return;
  }
  if (err instanceof InvoiceAlreadyInStockError) {
    res.status(409).json({ error: err.message, code: "already_in_stock", reviewId: err.reviewId });
    return;
  }
  if (err instanceof InvoiceAlreadyInStockReviewError) {
    res.status(409).json({ error: err.message, code: "already_in_review", reviewId: err.reviewId });
    return;
  }
  if (err instanceof InvoiceDraftInFinanceError) {
    res.status(409).json({ error: err.message, code: "draft_in_finance", invoiceId: err.invoiceId });
    return;
  }
  if (err instanceof InvoiceExistsNotRoutedError) {
    res.status(409).json({ error: err.message, code: "exists_not_routed", invoiceId: err.invoiceId });
    return;
  }
  if (err instanceof StockImportNoLinesError) {
    res.status(422).json({ error: err.message, code: "extraction_failed" });
    return;
  }
  if (err instanceof StockReviewRemovalConfirmationRequiredError) {
    res.status(409).json({ error: err.message, requiresConfirmation: true });
    return;
  }
  if (err instanceof NotAPaymentDocumentError) {
    res.status(422).json({ error: err.message, code: "not_payment_document" });
    return;
  }
  if (err instanceof ObligationAlreadyRegisteredError) {
    res.status(409).json({ error: err.message, code: "obligation_exists", existing: err.existing });
    return;
  }
  if (err instanceof NotAFiscalInvoiceError) {
    res.status(422).json({ error: err.message, code: "not_fiscal_invoice", documentType: err.documentType });
    return;
  }
  if (err instanceof LineDetailModeError || err instanceof LinesTotalMismatchError) {
    res.status(422).json({ error: (err as Error).message });
    return;
  }
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: "Internal server error" });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Tipo de ficheiro não suportado. Use PDF, JPG ou PNG."));
    }
  },
});

/** Fila de documentos (fase 3): vários ficheiros; o tipo e o tamanho são verificados por ficheiro no domínio. */
const inboxUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 20 } });

/**
 * O conteúdo manda, não a extensão (2026-12-13): recusa o que não é PDF/JPG/PNG por dentro e corrige o
 * tipo de um PNG chamado «.jpg». Devolve false depois de responder 422.
 */
function trueContentType(file: Express.Multer.File, res: Response): boolean {
  const check = checkIncomingFile({ contentType: file.mimetype, sizeBytes: file.size, head: file.buffer.subarray(0, 1024) });
  if (!check.ok) {
    res.status(422).json({ error: INCOMING_REJECTION_MESSAGE[check.reason], code: `file_${check.reason}` });
    return false;
  }
  file.mimetype = check.contentType;
  return true;
}

export function createInvoiceRouter(ports: InvoicePorts, idempotencyStore: IdempotencyStore): Router {
  const router = Router();
  // Idempotency-Key opcional nas escritas que criam/finalizam documentos (F1 §1.4): o mesmo pedido
  // repetido (duplo clique, retry de rede) devolve a resposta guardada e não volta a executar.
  const idem = idempotency(idempotencyStore);
  router.post("/invoices", idem);
  router.post("/invoices/import", idem);
  router.post("/invoices/:id/confirm", idem);

  // POST /invoices/supplier-logos/fill — um lote de fornecedores sem logótipo (o ecrã repete com `after`
  // até `next` ser null). Permissão: Fornecedores (Gerir), classificada antes da regra geral de faturas.
  router.post("/invoices/supplier-logos/fill", async (req, res) => {
    if (!ports.fillSupplierLogos) {
      res.status(404).json({ error: "Indisponível." });
      return;
    }
    try {
      const body = (req.body ?? {}) as { after?: unknown };
      const result = await ports.fillSupplierLogos.fillMissing(req.auth!.orgId, typeof body.after === "string" ? { after: body.after } : {});
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/payables-summary — Total a pagar | Em atraso (respeita pesquisa, período, fornecedor, loja, moeda).
  router.get("/invoices/payables-summary", async (req, res) => {
    try {
      const q = req.query as Record<string, string | undefined>;
      const pick = (k: string) => (typeof q[k] === "string" && q[k]!.trim() ? q[k]!.trim() : undefined);
      const filter: { search?: string; from?: string; to?: string; supplierId?: string; locationId?: string; currency?: string } = {};
      for (const k of ["search", "from", "to", "supplierId", "locationId", "currency"] as const) {
        const v = pick(k);
        if (v !== undefined) filter[k] = v;
      }
      res.json(await ports.getPayablesSummary.execute(req.auth!.orgId, filter));
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/allocations — repartições «Por valores» (análise por CC, montantes líquidos).
  router.get("/invoices/allocations", async (req, res) => {
    try {
      res.json(await ports.listInvoiceAllocations.execute(req.auth!.orgId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:id/draft — «Guardar rascunho»: grava sem lançar (sem obrigação nem revisão de Stock).
  router.post("/invoices/:id/draft", async (req, res) => {
    try {
      res.json(await ports.saveInvoiceDraft.execute({ ...(req.body as object), organizationId: req.auth!.orgId, id: req.params.id, actor: req.auth!.email || req.auth!.sub }));
    } catch (err) {
      handleError(res, err);
    }
  });

  // PUT /invoices/:id/allocations — repartição «Por valores» de uma fatura lançada (soma = base líquida).
  router.put("/invoices/:id/allocations", async (req, res) => {
    try {
      const b = (req.body ?? {}) as { allocations?: AllocationCommand[]; expectedVersion?: number; reason?: string };
      res.json(
        await ports.replaceInvoiceAllocations.execute({
          organizationId: req.auth!.orgId,
          id: req.params.id,
          allocations: Array.isArray(b.allocations) ? b.allocations : [],
          ...(typeof b.expectedVersion === "number" && { expectedVersion: b.expectedVersion }),
          ...(typeof b.reason === "string" && { reason: b.reason }),
          actor: req.auth!.email || req.auth!.sub,
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/stock-routing-suggestion — «Enviar para Stock» sugerido + motivo (F2 §2.1).
  router.post("/invoices/stock-routing-suggestion", async (req, res) => {
    try {
      const b = (req.body ?? {}) as { supplierId?: string | null; locationId?: string | null; categoryIds?: unknown };
      const categoryIds = Array.isArray(b.categoryIds) ? b.categoryIds.filter((c): c is string => typeof c === "string") : [];
      res.json(await ports.suggestStockRouting.suggest(req.auth!.orgId, { supplierId: b.supplierId ?? null, locationId: b.locationId ?? null, categoryIds }));
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/lines — all invoice lines (for CC analytics)
  router.get("/invoices/lines", async (req, res) => {
    try {
      const lines = await ports.listInvoiceLines.execute(req.auth!.orgId);
      res.json(lines);
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices
  router.get("/invoices", async (req, res) => {
    try {
      const { supplierId, costCenterId, status, reconciliationStatus, from, to, isDirectDebit, documentType, search } = req.query as Record<string, string | undefined>;
      const filter: Parameters<typeof ports.listInvoices.execute>[1] = {};
      if (supplierId !== undefined) filter.supplierId = supplierId;
      if (costCenterId !== undefined) filter.costCenterId = costCenterId;
      if (status !== undefined) filter.status = status as InvoiceStatus;
      if (reconciliationStatus !== undefined) filter.reconciliationStatus = reconciliationStatus as import("../../domain/entities/invoice.js").ReconciliationStatus;
      if (from !== undefined) filter.from = from;
      if (to !== undefined) filter.to = to;
      if (isDirectDebit !== undefined) filter.isDirectDebit = isDirectDebit === "true";
      if (documentType !== undefined) filter.documentType = documentType as import("../../domain/entities/invoice.js").InvoiceDocumentType;
      if (search !== undefined) filter.search = search;
      const invoices = await ports.listInvoices.execute(req.auth!.orgId, filter);
      res.json(invoices);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ── Fila de documentos recebidos (fase 3) — antes de /invoices/:id ──
  // POST /invoices/inbox — multipart `files` (até 20; PDF, JPG ou PNG até 20 MB) e `channel` (upload | photo).
  router.post("/invoices/inbox", (req, res, next) => {
    inboxUpload.array("files", 20)(req, res, (err: unknown) => {
      if (!err) return next();
      const code = (err as { code?: string }).code;
      const message = code === "LIMIT_FILE_SIZE" ? "Um dos ficheiros tem mais de 20 MB." : code === "LIMIT_FILE_COUNT" ? "No máximo 20 ficheiros de cada vez." : "Não foi possível receber os ficheiros.";
      res.status(code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: message, code: code ?? "upload_failed" });
    });
  }, async (req, res) => {
    try {
      const rd = ports.receivedDocuments;
      if (!rd) return void res.status(404).json({ error: "Não disponível" });
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) return void res.status(400).json({ error: "Nenhum ficheiro enviado.", code: "no_files" });
      const channel = (req.body as { channel?: string }).channel === "photo" ? "photo" : "upload";
      // O multer lê o nome do ficheiro como latin1: «Desinfestação» chegava «DesinfestaÃ§Ã£o».
      const utf8Name = (name: string) => {
        const decoded = Buffer.from(name, "latin1").toString("utf8");
        return decoded.includes("\uFFFD") ? name : decoded;
      };
      const result = await rd.submit.execute(req.auth!.orgId, files.map((f) => ({ buffer: f.buffer, filename: utf8Name(f.originalname), contentType: f.mimetype })), channel, req.auth!.email || req.auth!.sub);
      res.status(202).json(result);
      if (result.accepted.length) rd.processLater(req.auth!.orgId);
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/inbox — os 50 mais recentes e contagens.
  router.get("/invoices/inbox", async (req, res) => {
    try {
      if (!ports.receivedDocuments) return void res.status(404).json({ error: "Não disponível" });
      res.json(await ports.receivedDocuments.list.execute(req.auth!.orgId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/inbox/:id/retry — «Tentar de novo» (erro final) ou «Tentar agora» (antecipa a próxima tentativa).
  router.post("/invoices/inbox/:id/retry", async (req, res) => {
    try {
      const rd = ports.receivedDocuments;
      if (!rd) return void res.status(404).json({ error: "Não disponível" });
      await rd.retry.execute(req.auth!.orgId, req.params.id);
      res.status(202).json({ ok: true });
      rd.processLater(req.auth!.orgId);
    } catch (err) {
      handleError(res, err);
    }
  });

  // DELETE /invoices/inbox/:id — «Cancelar» (2026-12-14): tira da fila um documento que ainda não deu fatura.
  router.delete("/invoices/inbox/:id", async (req, res) => {
    try {
      const rd = ports.receivedDocuments;
      if (!rd) return void res.status(404).json({ error: "Não disponível" });
      await rd.cancel.execute(req.auth!.orgId, req.params.id);
      res.status(204).send();
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/inbox/:id/read-with-ai — «É fatura — ler com IA» (documento recusado por não ter QR).
  router.post("/invoices/inbox/:id/read-with-ai", async (req, res) => {
    try {
      const rd = ports.receivedDocuments;
      if (!rd) return void res.status(404).json({ error: "Não disponível" });
      await rd.readWithAi.execute(req.auth!.orgId, req.params.id);
      res.status(202).json({ ok: true });
      rd.processLater(req.auth!.orgId);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:id/read-lines — a IA lê as linhas de uma fatura lida só pelo QR (rascunho).
  router.post("/invoices/:id/read-lines", async (req, res) => {
    try {
      if (!ports.readInvoiceLines) return void res.status(404).json({ error: "Não disponível" });
      res.json(await ports.readInvoiceLines.execute(req.auth!.orgId, req.params.id, req.auth!.email || req.auth!.sub));
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:id/suggest-categories — sugere a categoria das linhas sem categoria de um rascunho (nunca muda as escolhidas).
  router.post("/invoices/:id/suggest-categories", async (req, res) => {
    try {
      if (!ports.suggestDraftCategories) return void res.status(404).json({ error: "Não disponível" });
      res.json(await ports.suggestDraftCategories.execute(req.auth!.orgId, req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/settings — antes de /invoices/:id (senão «settings» seria um id).
  router.get("/invoices/settings", async (req, res) => {
    try {
      if (!ports.getInvoiceSettings) return void res.status(404).json({ error: "Não disponível" });
      res.json(await ports.getInvoiceSettings.execute(req.auth!.orgId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // PUT /invoices/settings — body: { autoConfirmWithQr?: boolean, newScreenEnabled?: boolean } (só os indicados mudam)
  router.put("/invoices/settings", async (req, res) => {
    try {
      if (!ports.updateInvoiceSettings) return void res.status(404).json({ error: "Não disponível" });
      const body = (req.body ?? {}) as { autoConfirmWithQr?: unknown; newScreenEnabled?: unknown };
      res.json(await ports.updateInvoiceSettings.execute(req.auth!.orgId, { autoConfirmWithQr: body.autoConfirmWithQr, newScreenEnabled: body.newScreenEnabled }, req.auth!.email));
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/:id/history — o que aconteceu à fatura (fase 2, B5).
  router.get("/invoices/:id/history", async (req, res) => {
    try {
      if (!ports.getInvoiceHistory) return void res.status(404).json({ error: "Não disponível" });
      res.json(await ports.getInvoiceHistory.execute(req.auth!.orgId, req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/:id
  router.get("/invoices/:id", async (req, res) => {
    try {
      const invoice = await ports.getInvoice.execute(req.auth!.orgId, req.params.id);
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices
  router.post("/invoices", async (req, res) => {
    try {
      const invoice = await ports.createInvoice.execute({
        ...(req.body as object),
        organizationId: req.auth!.orgId,
        actor: req.auth!.email || req.auth!.sub,
      } as Parameters<CreateInvoicePort["execute"]>[0]);
      res.status(201).json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:id
  router.patch("/invoices/:id", async (req, res) => {
    try {
      const invoice = await ports.updateInvoice.execute({
        ...req.body as object,
        organizationId: req.auth!.orgId,
        id: req.params.id,
        actor: req.auth!.email,
      });
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:id/paid
  router.patch("/invoices/:id/paid", async (req, res) => {
    try {
      const { paidAt, bankAccountId, paymentMethod, paymentNotes, amountCents, channel } = req.body as { paidAt?: string; bankAccountId?: string | null; paymentMethod?: string | null; paymentNotes?: string | null; amountCents?: number; channel?: "company_account" | "off_bank" };
      const paidCmd: Parameters<typeof ports.markInvoicePaid.execute>[0] = {
        organizationId: req.auth!.orgId,
        id: req.params.id,
      };
      if (paidAt !== undefined) paidCmd.paidAt = paidAt;
      if (bankAccountId !== undefined) paidCmd.bankAccountId = bankAccountId;
      if (paymentMethod !== undefined) paidCmd.paymentMethod = paymentMethod;
      if (paymentNotes !== undefined) paidCmd.paymentNotes = paymentNotes;
      if (amountCents !== undefined) paidCmd.amountCents = amountCents;
      if (channel !== undefined) paidCmd.channel = channel;
      paidCmd.actor = req.auth!.email;
      const invoice = await ports.markInvoicePaid.execute(paidCmd);
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:id/line-detail-mode
  router.patch("/invoices/:id/line-detail-mode", async (req, res) => {
    try {
      const { mode, confirmRemoveStockReview } = req.body as { mode: LineDetailMode; confirmRemoveStockReview?: boolean };
      const cmd: Parameters<typeof ports.setLineDetailMode.execute>[0] = {
        organizationId: req.auth!.orgId,
        id: req.params.id,
        mode,
        actor: req.auth!.email,
      };
      if (confirmRemoveStockReview !== undefined) cmd.confirmRemoveStockReview = confirmRemoveStockReview;
      const invoice = await ports.setLineDetailMode.execute(cmd);
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:id/status
  router.patch("/invoices/:id/status", async (req, res) => {
    try {
      const { status } = req.body as { status: InvoiceStatus };
      const invoice = await ports.setInvoiceStatus.execute({ organizationId: req.auth!.orgId, id: req.params.id, status });
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // DELETE /invoices/:id
  router.delete("/invoices/:id", async (req, res) => {
    try {
      const confirmRemoveStockReview = req.query.confirmRemoveStockReview === "true";
      await ports.deleteInvoice.execute({
        organizationId: req.auth!.orgId,
        id: req.params.id,
        confirmRemoveStockReview,
        actor: req.auth!.email,
        ...(typeof req.query.reason === "string" && { reason: req.query.reason }),
      });
      res.status(204).send();
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:invoiceId/lines
  router.post("/invoices/:invoiceId/lines", async (req, res) => {
    try {
      const body = req.body as {
        description: string;
        type?: InvoiceLineType;
        costCenterCategoryId?: string | null;
        category?: string | null;
        quantity: number;
        unit?: string | null;
        unitCostWithoutVat: number;
        vatRate: number;
        vatAmount: number;
        totalWithVat: number;
        locationId?: string | null;
        confirmRemoveStockReview?: boolean;
      };
      const line = await ports.addInvoiceLine.execute({
        organizationId: req.auth!.orgId,
        invoiceId: req.params.invoiceId,
        ...body,
        confirmRemoveStockReview: body.confirmRemoveStockReview === true,
        actor: req.auth!.email,
      });
      res.status(201).json(line);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:invoiceId/lines/:lineId — edit line values
  router.patch("/invoices/:invoiceId/lines/:lineId", async (req, res) => {
    try {
      const { description, quantity, unit, unitCostWithoutVat, vatRate, vatAmount, totalWithVat, locationId } =
        req.body as {
          description?: string;
          quantity?: number;
          unit?: string | null;
          unitCostWithoutVat?: number;
          vatRate?: number;
          vatAmount?: number;
          totalWithVat?: number;
          locationId?: string | null;
        };
      const cmd: Parameters<typeof ports.updateInvoiceLine.execute>[0] = {
        organizationId: req.auth!.orgId,
        invoiceId: req.params.invoiceId,
        lineId: req.params.lineId,
      };
      if (description !== undefined) cmd.description = description;
      if (quantity !== undefined) cmd.quantity = quantity;
      if (unit !== undefined) cmd.unit = unit;
      if (unitCostWithoutVat !== undefined) cmd.unitCostWithoutVat = unitCostWithoutVat;
      if (vatRate !== undefined) cmd.vatRate = vatRate;
      if (vatAmount !== undefined) cmd.vatAmount = vatAmount;
      if (totalWithVat !== undefined) cmd.totalWithVat = totalWithVat;
      if (locationId !== undefined) cmd.locationId = locationId;
      const line = await ports.updateInvoiceLine.execute(cmd);
      res.json(line);
    } catch (err) {
      handleError(res, err);
    }
  });

  // DELETE /invoices/:invoiceId/lines/:lineId
  router.delete("/invoices/:invoiceId/lines/:lineId", async (req, res) => {
    try {
      await ports.deleteInvoiceLine.execute(req.auth!.orgId, req.params.invoiceId, req.params.lineId, {
        confirmRemoveStockReview: req.query.confirmRemoveStockReview === "true",
        actor: req.auth!.email,
      });
      res.status(204).send();
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:invoiceId/lines/:lineId/classify
  router.patch("/invoices/:invoiceId/lines/:lineId/classify", async (req, res) => {
    try {
      const { classify, saveAsRule } = req.body as {
        classify: { type?: InvoiceLineType; costCenterCategoryId?: string | null; stockItemId?: string | null; channelId?: string | null };
        saveAsRule?: boolean;
      };
      const classifyCmd: Parameters<typeof ports.classifyInvoiceLine.execute>[0] = {
        organizationId: req.auth!.orgId,
        invoiceId: req.params.invoiceId,
        lineId: req.params.lineId,
        classify,
      };
      if (saveAsRule !== undefined) classifyCmd.saveAsRule = saveAsRule;
      const line = await ports.classifyInvoiceLine.execute(classifyCmd);
      res.json(line);
    } catch (err) {
      handleError(res, err);
    }
  });

  // PATCH /invoices/:invoiceId/lines/:lineId/deductibility — módulo Contabilidade
  router.patch("/invoices/:invoiceId/lines/:lineId/deductibility", async (req, res) => {
    try {
      const { deductiblePercentage, deductibilityOverrideReason } = req.body as {
        deductiblePercentage: number | null;
        deductibilityOverrideReason: string | null;
      };
      const line = await ports.setInvoiceLineDeductibilityOverride.execute({
        organizationId: req.auth!.orgId,
        invoiceId: req.params.invoiceId,
        lineId: req.params.lineId,
        deductiblePercentage,
        deductibilityOverrideReason,
      });
      res.json(line);
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/suggest-classification/:supplierId?description=...
  router.get("/invoices/suggest-classification/:supplierId", async (req, res) => {
    try {
      const { description } = req.query as { description?: string };
      const result = await ports.suggestLineClassification.execute(req.auth!.orgId, req.params.supplierId, description);
      res.json(result ?? null);
    } catch (err) {
      handleError(res, err);
    }
  });

  // GET /invoices/alerts
  router.get("/invoices/integrity/payable-duplicates", async (req, res) => {
    try {
      res.json(await ports.listPayableDuplicates.execute(req.auth!.orgId));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/invoices/alerts", async (req, res) => {
    try {
      const alerts = await ports.getInvoiceAlerts.execute(req.auth!.orgId);
      res.json(alerts);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/import — multipart upload (field: "file")
  router.post("/invoices/import", upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded. Use multipart field 'file'." });
        return;
      }
      if (!trueContentType(req.file, res)) return;
      const { documentType, treatAsInvoice, keepDraftLines } = req.body as { documentType?: string; treatAsInvoice?: string; keepDraftLines?: string };
      // Documento de cobrança (AT/SS)? Devolve a leitura para revisão e não cria fatura.
      // `treatAsInvoice=true` mantém o fluxo antigo à escolha do utilizador.
      if (ports.readPaymentDocument && treatAsInvoice !== "true") {
        const payment = await ports.readPaymentDocument.execute(req.auth!.orgId, { buffer: req.file.buffer, mimeType: req.file.mimetype }).catch(() => null);
        if (payment) {
          res.status(200).json(payment);
          return;
        }
      }
      const cmd: Parameters<typeof ports.importInvoice.execute>[0] = {
        organizationId: req.auth!.orgId,
        fileBuffer: req.file.buffer,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
      };
      if (documentType === "invoice" || documentType === "credit_note") cmd.documentType = documentType;
      // E4 (lote/segundo plano): `keepDraftLines=true` grava já as linhas lidas no rascunho.
      const importer = keepDraftLines === "true" && ports.importInvoiceKeepingLines ? ports.importInvoiceKeepingLines : ports.importInvoice;
      const result = await importer.execute({ ...cmd, actor: req.auth!.email || req.auth!.sub } as typeof cmd);
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/import-for-stock — F3c (multipart «file», `routeExisting`); permissão de Compras por rever.
  router.post("/invoices/import-for-stock", upload.single("file"), async (req, res) => {
    try {
      if (!ports.importInvoiceForStock) {
        res.status(404).json({ error: "Não disponível." });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded. Use multipart field 'file'." });
        return;
      }
      if (!trueContentType(req.file, res)) return;
      const result = await ports.importInvoiceForStock.execute({
        organizationId: req.auth!.orgId,
        fileBuffer: req.file.buffer,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        routeExisting: (req.body as { routeExisting?: string }).routeExisting === "true",
        actor: req.auth!.email || req.auth!.sub,
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:id/link-obligation — liga o documento de cobrança (multipart «file») a este registo
  router.post("/invoices/:id/link-obligation", upload.single("file"), async (req, res) => {
    try {
      if (!ports.linkObligation) {
        res.status(404).json({ error: "Não disponível." });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded. Use multipart field 'file'." });
        return;
      }
      res.json(
        await ports.linkObligation.execute({
          organizationId: req.auth!.orgId,
          invoiceId: req.params.id as string,
          fileBuffer: req.file.buffer,
          filename: req.file.originalname,
          mimeType: req.file.mimetype,
          actor: req.auth!.email || req.auth!.sub,
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/obligations — rascunho de obrigação a partir do documento de cobrança (multipart «file»)
  router.post("/invoices/obligations", upload.single("file"), async (req, res) => {
    try {
      if (!ports.createObligationDraft) {
        res.status(404).json({ error: "Não disponível." });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded. Use multipart field 'file'." });
        return;
      }
      const result = await ports.createObligationDraft.execute({
        organizationId: req.auth!.orgId,
        fileBuffer: req.file.buffer,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        force: (req.body as { force?: string }).force === "true",
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/:id/confirm
  router.post("/invoices/:id/confirm", async (req, res) => {
    try {
      const invoice = await ports.confirmImportedInvoice.execute({
        ...(req.body as object),
        organizationId: req.auth!.orgId,
        id: req.params.id,
        actor: req.auth!.email || req.auth!.sub,
      });
      res.json(invoice);
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /invoices/process-direct-debits — processa débitos diretos vencidos
  router.post("/invoices/process-direct-debits", async (req, res) => {
    try {
      const result = await ports.processDirectDebits.execute(req.auth!.orgId);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  return router;
}
