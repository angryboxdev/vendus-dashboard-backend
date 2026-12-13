import type { ImportInvoicePort, ImportInvoiceForStockPort } from "../../domain/ports/in/invoice.ports.js";
import type { ReadPaymentDocumentPort } from "../../domain/ports/in/payment-document.ports.js";
import type {
  ImportInvoiceFromEmailCommand,
  ImportInvoiceFromEmailPort,
  ImportInvoiceFromEmailResult,
} from "../../domain/ports/in/email-import.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import {
  AiBudgetExceededError,
  AiReadingFailedError,
  NothingReadError,
  OwnCompanyDocumentError,
  ProtectedPdfError,
  InvoiceAlreadyInStockError,
  InvoiceAlreadyInStockReviewError,
  InvoiceDraftInFinanceError,
  InvoiceExistsNotRoutedError,
  MissingFiscalQrError,
  NotAFiscalInvoiceError,
  StockImportNoLinesError,
} from "../../domain/errors.js";

const ACTOR = "email";
const PDF = "application/pdf";

/**
 * Mesmo caminho do import manual em lote (`keepDraftLines`): documento de cobrança AT/SS → recusado (como no
 * ecrã, que o trata à parte); senão rascunho com as linhas lidas e a marca «email». Para o Stock, o import do
 * Stock. Os duplicados são os do pipeline (hash do ficheiro, identidade fiscal).
 */
/** Avisos da leitura que a fila mostra junto do documento (a revisão não os recebe de outra forma). */
const QUEUE_WARNINGS = new Set(["photo_without_qr", "read_by_qr_ai_failed", "local_read_timeout", "buyer_other_nif", "buyer_final_consumer", "photo_qr_invalid", "issue_date_future"]);

export class ImportInvoiceFromEmailUseCase implements ImportInvoiceFromEmailPort {
  constructor(
    private readonly importInvoice: ImportInvoicePort,
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly readPaymentDocument?: ReadPaymentDocumentPort,
    private readonly importForStock?: ImportInvoiceForStockPort,
  ) {}

  async execute(command: ImportInvoiceFromEmailCommand): Promise<ImportInvoiceFromEmailResult> {
    const { organizationId, fileBuffer, filename } = command;
    const mimeType = command.mimeType ?? PDF;
    const actor = command.actor ?? ACTOR;
    const markEmail = command.markEmailIntake !== false;
    const isPaymentDocumentSafe = async () =>
      !!this.readPaymentDocument && !!(await this.readPaymentDocument.execute(organizationId, { buffer: fileBuffer, mimeType }).catch(() => null));
    try {
      // O documento de cobrança (AT/SS) não tem QR de fatura: no caminho «o QR da AT manda» só se verifica
      // quando não há QR (cada fatura é lida uma só vez — memória do servidor, 2026-12-05). No Stock, antes.
      if (command.destination === "stock" && (await isPaymentDocumentSafe())) {
        return { outcome: "rejected", code: "payment_document", message: "Documento de cobrança (AT/Segurança Social): importe-o à mão em Faturas." };
      }

      if (command.destination === "stock") {
        if (!this.importForStock) return { outcome: "retry_later", message: "Importação para o Stock indisponível." };
        const r = await this.importForStock.execute({ organizationId, fileBuffer, filename, mimeType, actor });
        if (r.kind === "routed") return { outcome: "duplicate", invoiceId: r.invoiceId, message: "A fatura já estava lançada e foi enviada para Compras por rever." };
        if (markEmail) await this.invoiceRepo.setIntakeSource(organizationId, r.invoiceId, "email");
        return { outcome: "imported", invoiceIds: [r.invoiceId] };
      }

      const r = await this.importInvoice.execute({ organizationId, fileBuffer, filename, mimeType, actor, qrFirst: true, allowAiWithoutQr: command.allowAiWithoutQr === true } as Parameters<ImportInvoicePort["execute"]>[0]);
      if (r.reused) {
        return {
          outcome: "duplicate",
          invoiceId: r.invoice.id,
          message: r.reused === "same_file" ? "O mesmo ficheiro já tinha sido importado." : "Esta fatura já existe (mesmo fornecedor e número).",
        };
      }
      const invoiceIds = [r.invoice.id, ...(r.siblings ?? []).filter((s) => !s.reused).map((s) => s.invoice.id)];
      if (markEmail) for (const id of invoiceIds) await this.invoiceRepo.setIntakeSource(organizationId, id, "email");
      const warning = r.reading?.issues.find((i) => QUEUE_WARNINGS.has(i.code))?.detail;
      return { outcome: "imported", invoiceIds, ...(r.reading ? { reading: { source: r.reading.source, aiCalls: r.reading.aiCalls } } : {}), ...(r.linesPending && { linesPending: true }), ...(warning && { warning }) };
    } catch (e) {
      if (e instanceof NotAFiscalInvoiceError) return { outcome: "rejected", code: "not_invoice", message: e.message };
      if (e instanceof MissingFiscalQrError) {
        if (await isPaymentDocumentSafe()) return { outcome: "rejected", code: "payment_document", message: "Documento de cobrança (AT/Segurança Social): importe-o à mão em Faturas." };
        return { outcome: "rejected", code: "no_qr", message: e.message };
      }
      if (e instanceof StockImportNoLinesError) return { outcome: "rejected", code: "no_lines", message: e.message };
      if (e instanceof InvoiceAlreadyInStockError || e instanceof InvoiceAlreadyInStockReviewError) {
        return { outcome: "duplicate", invoiceId: null, message: e.message };
      }
      if (e instanceof InvoiceDraftInFinanceError || e instanceof InvoiceExistsNotRoutedError) {
        return { outcome: "duplicate", invoiceId: e.invoiceId ?? null, message: e.message };
      }
      if (e instanceof AiBudgetExceededError) return { outcome: "retry_later", message: e.message };
      if (e instanceof AiReadingFailedError) return { outcome: "retry_later", message: e.message };
      if (e instanceof NothingReadError) return { outcome: "rejected", code: "unreadable", message: e.message };
      if (e instanceof OwnCompanyDocumentError) return { outcome: "rejected", code: "not_invoice", message: e.message };
      if (e instanceof ProtectedPdfError) return { outcome: "rejected", code: "unreadable", message: e.message };
      throw e;
    }
  }
}
