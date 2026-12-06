import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { AiBudgetExceededError, CannotReadLinesError, InvoiceNotFoundError } from "../../domain/errors.js";
import type { InvoiceDTO } from "../../domain/ports/in/invoice.ports.js";
import type { AiBudgetPort } from "../../domain/ports/out/ai-budget.port.js";
import type { AiExtractionPort } from "../../domain/ports/out/ai-extraction.port.js";
import type { DocumentStoragePort } from "../../domain/ports/out/document-storage.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import { sanitizeExtractedLines } from "../../domain/services/extracted-lines.service.js";
import { parseAtQr } from "../../domain/services/reading/fiscal-qr.js";
import { applyQrToExtraction, enforceQrLines, readingToExtraction } from "../../domain/services/reading/reading-to-extraction.js";
import { readInvoice } from "../../domain/services/reading/invoice-reader.service.js";
import type { InvoiceLayout } from "../../domain/services/reading/invoice-layout.js";
import type { PdfContentReaderPort } from "../../domain/ports/out/pdf-content-reader.port.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import type { SaveInvoiceDraftUseCase } from "./save-invoice-draft.use-case.js";
import { extractedToLineCommand } from "./shared-extracted-draft.js";
import { toInvoiceDTO } from "./shared.js";
import type { LineCategorySuggester } from "./shared-line-categories.js";
import type { SupplierLookupPort } from "../../domain/ports/out/supplier-lookup.port.js";

const READABLE = new Set(["draft_ai", "pending_review"]);
const mimeOf = (url: string) => (/\.png(\?|$)/i.test(url) ? "image/png" : /\.jpe?g(\?|$)/i.test(url) ? "image/jpeg" : "application/pdf");

/**
 * «Ler linhas» (decisão A, 2026-12-05): uma fatura lida só pelo QR (ou um rascunho antigo cuja leitura
 * falhou) fica com as bases por taxa como linhas. Para o detalhe, PRIMEIRO o leitor do fornecedor
 * (Makro e outros modelos: rápido, sem IA, conferido ao cêntimo); só sem modelo, a IA. Com QR, as linhas
 * têm de fechar com ele (senão ficam as bases do QR, como na importação). Só em rascunhos.
 */
export class ReadInvoiceLinesUseCase {
  constructor(
    private readonly invoiceRepo: Pick<InvoiceRepositoryPort, "findById">,
    private readonly storage: Pick<DocumentStoragePort, "read">,
    private readonly ai: AiExtractionPort,
    private readonly saveDraft: Pick<SaveInvoiceDraftUseCase, "execute">,
    private readonly aiBudget?: AiBudgetPort | null,
    /** Leitor do fornecedor (o mesmo da importação). Sem ele, só a IA. */
    private readonly local?: { pdf: PdfContentReaderPort; layouts: InvoiceLayout[] } | null,
    /** Categoria sugerida por linha, como na importação (2026-12-06). Sem ela, as linhas ficam por classificar. */
    private readonly categories?: { suggester: Pick<LineCategorySuggester, "suggest">; suppliers: Pick<SupplierLookupPort, "findById"> } | null,
  ) {}

  /** Leitura pelo modelo do fornecedor (só PDF): aceite como na importação. */
  private async readByLayout(buffer: Buffer, mime: string): Promise<AiExtractionResult | null> {
    if (!this.local || mime !== "application/pdf") return null;
    const content = await this.local.pdf.read(buffer, mime).catch(() => null);
    if (!content) return null;
    const reading = readInvoice(content, this.local.layouts);
    const layout = this.local.layouts.find((l) => l.id === reading.layout);
    const accepted = reading.status !== "unsupported" && reading.lines.length > 0 && (!layout?.strict || reading.status === "ready");
    return accepted ? readingToExtraction(reading) : null;
  }

  async execute(organizationId: OrganizationId, id: string, actor: string): Promise<{ invoice: InvoiceDTO; linesRead: number; note: string | null }> {
    const inv = await this.invoiceRepo.findById(organizationId, id);
    if (!inv) throw new InvoiceNotFoundError(id);
    if (!READABLE.has(inv.status)) throw new CannotReadLinesError("Só se leem linhas numa fatura por rever.");
    if (!inv.attachmentUrl) throw new CannotReadLinesError("A fatura não tem o ficheiro guardado.");
    const buffer = await this.storage.read(inv.attachmentUrl, organizationId);
    const mime = mimeOf(inv.attachmentUrl);
    let extraction: AiExtractionResult;
    const byLayout = await this.readByLayout(buffer, mime);
    if (byLayout) {
      extraction = byLayout;
    } else {
      if (this.aiBudget) {
        const b = await this.aiBudget.consume(organizationId, "invoice_extraction");
        if (!b.allowed) throw new AiBudgetExceededError(b.limit);
      }
      const raw = await this.ai.extract(buffer, mime);
      extraction = { ...raw, lines: sanitizeExtractedLines(raw.lines).lines };
    }
    let note: string | null = null;
    const fields = inv.fiscalQrFields;
    if (fields && Object.keys(fields).length) {
      const text = Object.keys(fields).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((k) => `${k}:${fields[k]}`).join("*");
      const parsed = parseAtQr(text);
      if (parsed.ok) {
        const enforced = enforceQrLines(applyQrToExtraction(extraction, [parsed.qr]), [parsed.qr]);
        extraction = enforced.extraction;
        note = enforced.note;
      }
    }
    if (extraction.lines.length === 0) throw new CannotReadLinesError("A IA não encontrou linhas neste documento.");
    const supplier = this.categories && inv.supplierId ? await this.categories.suppliers.findById(organizationId, inv.supplierId).catch(() => null) : null;
    const classifications = this.categories ? await this.categories.suggester.suggest(organizationId, supplier, extraction).catch(() => []) : [];
    const byIndex = new Map(classifications.map((c) => [c.index, c]));
    const a = extraction.amounts;
    await this.saveDraft.execute({
      organizationId,
      id,
      lines: extraction.lines.map((l, i) => {
        const c = byIndex.get(i);
        return extractedToLineCommand({
          ...(l.meta && { meta: l.meta }),
          ...(c && { suggestedCostCenterCategoryId: c.categoryId, classificationSource: c.source, classificationEvidence: c.evidence }),
          description: l.description,
          quantity: l.quantity,
          unitPriceWithoutVat: l.unitPriceWithoutVat,
          vatRate: l.vatRate,
          vatAmount: l.vatAmount,
          totalWithoutVat: l.totalWithoutVat,
          totalWithVat: l.totalWithVat,
          quantityText: l.quantityText ?? null,
          unitPriceText: l.unitPriceText ?? null,
          grossWithoutDiscount: l.grossWithoutDiscount ?? null,
          discountPct: l.discountPct ?? null,
          discountAmount: l.discountAmount ?? null,
        } as Parameters<typeof extractedToLineCommand>[0]);
      }),
      financialMode: "by_item",
      // Os valores do documento (descontos globais/rodapé, quadro de IVA), como na importação.
      ...(a && {
        amounts: {
          globalDiscount:
            (a.globalDiscountPct ?? 0) > 0 ? { kind: "pct", value: a.globalDiscountPct! } : (a.globalDiscountAmount ?? 0) > 0 ? { kind: "amount", value: a.globalDiscountAmount! } : null,
          footerDiscountCents: a.footerDiscountAmount,
          vatSummary: a.vatSummary,
        },
      }),
      actor,
    } as Parameters<SaveInvoiceDraftUseCase["execute"]>[0]);
    const saved = await this.invoiceRepo.findById(organizationId, id);
    return { invoice: toInvoiceDTO(saved ?? inv), linesRead: extraction.lines.length, note };
  }
}
