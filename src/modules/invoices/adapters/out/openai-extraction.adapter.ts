import OpenAI from "openai";
import { pdf as pdfToImg } from "pdf-to-img";
import type { AiExtractionPort } from "../../domain/ports/out/ai-extraction.port.js";
import type { AiExtractionResult, AiExtractedLine } from "../../domain/entities/ai-extraction-result.js";
import { AiReadingFailedError } from "../../domain/errors.js";

const EXTRACTION_PROMPT = `You are a financial document parser. Extract the following fields from this invoice document and return ONLY valid JSON, no markdown, no explanation.

Fields to extract:
- supplierName (string or null)
- supplierNif (string or null) — tax identification number
- supplierAddress (string or null)
- supplierEmail (string or null)
- invoiceNumber (string or null)
- issueDate (string "YYYY-MM-DD" or null)
- dueDate (string "YYYY-MM-DD" or null)
- subtotalWithoutVat (integer in cents, or null) — amount before VAT, ALWAYS as a positive magnitude even if the document is a credit note
- vatAmount (integer in cents, or null) — total VAT, always positive magnitude
- totalWithVat (integer in cents, or null) — total amount including VAT, always positive magnitude
- currency (string, e.g. "EUR", or null)
- confidence (number 0.0–1.0) — your confidence in the overall extraction accuracy
- documentType ("invoice" or "credit_note") — determine whether this document is a regular invoice or a CREDIT NOTE. Look for terms such as "Nota de Crédito", "Nota Crédito", "NC", "Credit Note" (in the title/header or near the document number). Default to "invoice" when unsure.
- lines (array of objects with: description, quantity, unitPriceWithoutVat, vatRate, vatAmount, totalWithoutVat, totalWithVat — all optional integers in cents except vatRate and quantity which are decimals)
  Each line may also have: quantityText and unitPriceText (the quantity and unit price EXACTLY as printed, e.g. "20.000", "1,235" — do not reinterpret), grossWithoutDiscount (line amount before discount, cents), discountPct (line discount in %, e.g. 10) or discountAmount (line discount in cents). unitPriceWithoutVat is the price BEFORE discount. Use null when not printed; never invent a discount.
  vatRate: the rate printed for the line (e.g. 6, 13, 23). If no rate is printed, use null — NEVER assume 0.
- globalDiscountPct / globalDiscountAmount (cents) — an additional discount applied to the whole document, only if clearly present; null otherwise
- footerDiscountAmount (cents) — the discount total printed in the footer/summary, if any (it may just summarise the line discounts)
- vatSummary (array of { rate, baseCents, vatCents }) — the VAT table by rate as printed in the document; null if absent
- validationIssues (array of strings for any issues you detected, e.g. "values_unclear", "partial_document", "multiple_pages")

Return JSON only. Example structure:
{
  "supplierName": "Makro Portugal SA",
  "supplierNif": "500123456",
  "supplierAddress": "Av. das Forças Armadas, 1600-079 Lisboa",
  "supplierEmail": null,
  "invoiceNumber": "MKR-2026-0421",
  "issueDate": "2026-06-01",
  "dueDate": "2026-07-01",
  "subtotalWithoutVat": 100000,
  "vatAmount": 23000,
  "totalWithVat": 123000,
  "currency": "EUR",
  "confidence": 0.95,
  "documentType": "invoice",
  "lines": [],
  "validationIssues": []
}`;

interface RawExtractionJson {
  supplierName?: string | null;
  supplierNif?: string | null;
  supplierAddress?: string | null;
  supplierEmail?: string | null;
  invoiceNumber?: string | null;
  issueDate?: string | null;
  dueDate?: string | null;
  subtotalWithoutVat?: number | null;
  vatAmount?: number | null;
  totalWithVat?: number | null;
  currency?: string | null;
  confidence?: number;
  documentType?: "invoice" | "credit_note" | null;
  lines?: Array<{
    description?: string;
    quantity?: number | null;
    unitPriceWithoutVat?: number | null;
    vatRate?: number | null;
    vatAmount?: number | null;
    totalWithoutVat?: number | null;
    totalWithVat?: number | null;
    quantityText?: string | number | null;
    unitPriceText?: string | number | null;
    grossWithoutDiscount?: number | null;
    discountPct?: number | null;
    discountAmount?: number | null;
  }>;
  globalDiscountPct?: number | null;
  globalDiscountAmount?: number | null;
  footerDiscountAmount?: number | null;
  vatSummary?: Array<{ rate?: number | null; baseCents?: number | null; vatCents?: number | null }> | null;
  validationIssues?: string[];
}

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export class OpenAiExtractionAdapter implements AiExtractionPort {
  private readonly openai: OpenAI;

  /**
   * `renderPdf`: páginas do PDF em PNG. Em produção vem do processo filho (`IsolatedPdfContentReaderAdapter`),
   * para a conversão não esgotar a memória do servidor; sem ele, converte aqui (testes/scripts).
   * A chamada à IA tem limite de tempo (sem ele, uma resposta que não chega prendia a leitura para sempre).
   */
  constructor(
    apiKey: string,
    private readonly renderPdf?: (buffer: Buffer) => Promise<Buffer[]>,
  ) {
    this.openai = new OpenAI({ apiKey, timeout: 45_000, maxRetries: 1 });
  }

  async extract(fileBuffer: Buffer, mimeType: string): Promise<AiExtractionResult> {
    const isImage = mimeType.startsWith("image/");
    const isPdf = mimeType === "application/pdf";

    if (!isImage && !isPdf) {
      throw new Error(`Unsupported mimeType for extraction: ${mimeType}`);
    }

    let raw: RawExtractionJson;

    try {
      if (isPdf) {
        // PDFs are not supported as image_url by the Vision API — convert each page to PNG first
        raw = await this.extractFromPdf(fileBuffer);
      } else {
        const base64 = fileBuffer.toString("base64");
        const dataUrl = `data:${mimeType};base64,${base64}`;
        raw = await this.extractFromImage(dataUrl);
      }
    } catch (err) {
      throw classifyAiFailure(err);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiReadingFailedError("unreadable_response");

    return this.parseResult(raw);
  }

  private async extractFromPdf(buffer: Buffer): Promise<RawExtractionJson> {
    const pageImages: OpenAI.Chat.ChatCompletionContentPart[] = [];
    const pages = this.renderPdf ? await this.renderPdf(buffer) : await renderInProcess(buffer);
    for (const pageBuffer of pages) {
      pageImages.push({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${pageBuffer.toString("base64")}`, detail: "high" },
      });
    }
    if (pageImages.length === 0) {
      throw new Error("pdf_conversion_failed");
    }
    return this.callVisionApi([{ type: "text", text: EXTRACTION_PROMPT }, ...pageImages]);
  }

  private async extractFromImage(imageUrl: string): Promise<RawExtractionJson> {
    return this.callVisionApi([
      { type: "text", text: EXTRACTION_PROMPT },
      { type: "image_url", image_url: { url: imageUrl, detail: "high" } },
    ]);
  }

  private async callVisionApi(content: OpenAI.Chat.ChatCompletionContentPart[]): Promise<RawExtractionJson> {
    const response = await this.openai.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 2000,
      messages: [{ role: "user", content }],
    });

    const text = response.choices[0]?.message?.content ?? "";
    const jsonText = text.replace(/```json\n?|\n?```/g, "").trim();
    return JSON.parse(jsonText) as RawExtractionJson;
  }

  private parseResult(raw: RawExtractionJson): AiExtractionResult {
    const lines: AiExtractedLine[] = (raw.lines ?? []).map((l) => ({
      description: l.description ?? "",
      quantity: l.quantity ?? null,
      unitPriceWithoutVat: l.unitPriceWithoutVat ?? null,
      vatRate: l.vatRate ?? null,
      vatAmount: l.vatAmount ?? null,
      totalWithoutVat: l.totalWithoutVat ?? null,
      totalWithVat: l.totalWithVat ?? null,
      quantityText: l.quantityText == null ? null : String(l.quantityText),
      unitPriceText: l.unitPriceText == null ? null : String(l.unitPriceText),
      grossWithoutDiscount: numOrNull(l.grossWithoutDiscount),
      discountPct: numOrNull(l.discountPct),
      discountAmount: numOrNull(l.discountAmount),
    }));
    const vatSummary = (raw.vatSummary ?? [])
      .filter((v) => typeof v.rate === "number" && typeof v.baseCents === "number" && typeof v.vatCents === "number")
      .map((v) => ({ rate: v.rate!, baseCents: Math.round(v.baseCents!), vatCents: Math.round(v.vatCents!) }));

    return {
      supplierName: raw.supplierName ?? null,
      supplierNif: raw.supplierNif ?? null,
      supplierAddress: raw.supplierAddress ?? null,
      supplierEmail: raw.supplierEmail ?? null,
      invoiceNumber: raw.invoiceNumber ?? null,
      issueDate: raw.issueDate ? new Date(raw.issueDate) : null,
      dueDate: raw.dueDate ? new Date(raw.dueDate) : null,
      subtotalWithoutVat: raw.subtotalWithoutVat ?? null,
      vatAmount: raw.vatAmount ?? null,
      totalWithVat: raw.totalWithVat ?? null,
      currency: raw.currency ?? null,
      confidence: typeof raw.confidence === "number" ? Math.max(0, Math.min(1, raw.confidence)) : 0.5,
      documentType: raw.documentType === "credit_note" ? "credit_note" : raw.documentType === "invoice" ? "invoice" : null,
      lines,
      amounts: {
        globalDiscountPct: numOrNull(raw.globalDiscountPct),
        globalDiscountAmount: numOrNull(raw.globalDiscountAmount),
        footerDiscountAmount: numOrNull(raw.footerDiscountAmount),
        vatSummary: vatSummary.length ? vatSummary : null,
      },
      validationIssues: raw.validationIssues ?? [],
    };
  }

}

/**
 * Motivo exato da falha da IA (2026-12-13): a mensagem chega ao ecrã e à fila — antes a falha era
 * engolida e gravava-se um rascunho vazio sem aviso.
 */
export function classifyAiFailure(err: unknown): AiReadingFailedError {
  if (err instanceof AiReadingFailedError) return err;
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) return new AiReadingFailedError("auth");
  if (err instanceof OpenAI.RateLimitError) return new AiReadingFailedError(err.code === "insufficient_quota" ? "quota" : "rate_limit");
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new AiReadingFailedError("timeout");
  if (err instanceof SyntaxError) return new AiReadingFailedError("unreadable_response");
  if (err instanceof Error && err.message === "pdf_conversion_failed") return new AiReadingFailedError("unavailable", "não foi possível converter o PDF em imagem");
  if (err instanceof OpenAI.APIError && err.status) return new AiReadingFailedError("unavailable", `HTTP ${err.status}`);
  if (err instanceof OpenAI.APIConnectionError) return new AiReadingFailedError("unavailable", "sem ligação ao serviço de IA");
  return new AiReadingFailedError("unavailable", err instanceof Error ? err.message : String(err));
}

/** Conversão no próprio processo (só sem `renderPdf`: testes e scripts). */
async function renderInProcess(buffer: Buffer): Promise<Buffer[]> {
  const pages: Buffer[] = [];
  for await (const page of await pdfToImg(buffer, { scale: 2 })) pages.push(page as Buffer);
  return pages;
}
