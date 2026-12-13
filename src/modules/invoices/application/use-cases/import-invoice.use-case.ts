import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { Invoice } from "../../domain/entities/invoice.js";
import type {
  ImportInvoicePort,
  ImportInvoiceCommand,
  InvoiceImportResultDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { DocumentStoragePort } from "../../domain/ports/out/document-storage.port.js";
import type { AiExtractionPort } from "../../domain/ports/out/ai-extraction.port.js";
import type { ImageQrReaderPort } from "../../domain/ports/out/image-qr-reader.port.js";
import type { SupplierLookupPort, SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import type { SupplierHintPort } from "../../domain/ports/out/supplier-hint.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import { normalizeNif } from "../../domain/utils/nif.js";
import { normalizeSupplierName, supplierNameSimilarity, FUZZY_MATCH_THRESHOLD } from "../../domain/utils/supplier-name.js";
import { toInvoiceDTO } from "./shared.js";
import { createHash } from "node:crypto";
import type { FiscalIdentityPort } from "../../domain/ports/out/fiscal-identity.port.js";
import type { PdfContentReaderPort } from "../../domain/ports/out/pdf-content-reader.port.js";
import type { InvoiceReadingWritePort } from "../../domain/ports/out/invoice-reading-write.port.js";
import type { ClassifyInvoiceLinesPort } from "../../domain/ports/in/classify-invoice-lines.port.js";
import type { InvoiceLayout } from "../../domain/services/reading/invoice-layout.js";
import type { InvoiceReading } from "../../domain/entities/invoice-reading.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import type { LineClassification } from "../../domain/services/classification/line-classifier.js";
import { readInvoice } from "../../domain/services/reading/invoice-reader.service.js";
import { readingToExtraction } from "../../domain/services/reading/reading-to-extraction.js";
import { sanitizeExtractedLines } from "../../domain/services/extracted-lines.service.js";
import { applyQrToExtraction, enforceQrLines, qrPerLineVatRoundingNote } from "../../domain/services/reading/reading-to-extraction.js";
import { otherFiscalQrs, readFiscalQr } from "../../domain/services/reading/invoice-reader.service.js";
import { ACCEPTED_FISCAL_DOCUMENT_TYPES, AiBudgetExceededError, AiReadingFailedError, MissingFiscalQrError, NotAFiscalInvoiceError, NothingReadError, OwnCompanyDocumentError, ProtectedPdfError } from "../../domain/errors.js";
import { buyerNifNotes, QR_ONLY_NOTE, qrOnlyAfterAiFailureNote, qrOnlyExtraction } from "../../domain/services/reading/qr-only.js";
import type { AiBudgetPort } from "../../domain/ports/out/ai-budget.port.js";
import type { RecurrenceCategoryHintPort } from "../../domain/ports/out/recurrence-category-hint.port.js";
import { LineCategorySuggester } from "./shared-line-categories.js";
import type { InvoiceLinesPendingPort } from "../../domain/ports/out/invoice-lines-pending.port.js";
import type { FiscalQr, PdfContent, ReadingIssue } from "../../domain/entities/invoice-reading.js";

const AI_CONFIDENCE_REVIEW_THRESHOLD = 0.7;
const VALUE_DISCREPANCY_MARGIN_CENTS = 2;
/**
 * Limite da leitura local (texto + QR). Generoso: ler o QR evita uma chamada à IA (que também
 * demora) e dá identidade e totais certificados; o servidor (Render starter) é bem mais lento do
 * que uma máquina de desenvolvimento. Ultrapassado → segue pela IA, com aviso na revisão.
 */
const LOCAL_READ_TIMEOUT_MS = 20_000;

/** Resultado da leitura local (sem IA): PDF (texto + QR) ou fotografia (só QR). */
type LocalReading = { reading: InvoiceReading | null; qr: FiscalQr | null; qrType: string | null; qrNotes: ReadingIssue[]; otherQrs: FiscalQr[]; timedOut: boolean; header: InvoiceReading["header"] | null; readFailed?: boolean };

/** A IA não leu nada de uma fatura: sem fornecedor, sem NIF, sem total e sem linhas. */
function isEmptyReading(r: AiExtractionResult): boolean {
  return !r.supplierName?.trim() && !r.supplierNif?.trim() && !r.totalWithVat && !r.subtotalWithoutVat && r.lines.length === 0;
}

/**
 * Leitor inteligente (E3): leitura determinística (QR + texto do PDF) antes da IA e
 * categoria sugerida por linha. Opcional — sem ela a importação é a de sempre.
 */
export interface SmartReadingDeps {
  pdf: PdfContentReaderPort;
  layouts: InvoiceLayout[];
  readingWrite: InvoiceReadingWritePort;
  classifyLines: ClassifyInvoiceLinesPort | null;
  /** Orçamento diário de IA por organização (sem ele, sem limite). */
  aiBudget?: AiBudgetPort | null;
  /** Sub-categoria das recorrências do fornecedor — recurso para linhas sem classificação. */
  recurrenceCategoryHint?: RecurrenceCategoryHintPort | null;
  /**
   * «O QR da AT manda»: as linhas fazem falta para este fornecedor? (vai ao Stock → sim). Sem resposta, sim
   * (lê-se como antes). Só usado com `qrFirst`.
   */
  linesNeeded?: ((organizationId: OrganizationId, supplier: { id: string; defaultCostCenterCategoryId: string | null; defaultLocationId?: string | null }) => Promise<boolean>) | null;
  /**
   * «Linhas por ler» (2026-12-06): com esta porta, um fornecedor conhecido cujas linhas fazem falta entra
   * na mesma só pelo QR (logo em «Por rever», sem IA) e as linhas leem-se depois, em segundo plano.
   * Sem ela, lê-se pela IA na hora (como antes).
   */
  linesPending?: InvoiceLinesPendingPort | null;
  /**
   * QR da AT nas fotografias (JPG/PNG), lido localmente (2026-12-13): com ele, uma fotografia de um
   * talão ou fatura entra com os valores certificados e a IA só serve para o nome e as linhas.
   */
  imageQr?: ImageQrReaderPort | null;
}

export class ImportInvoiceUseCase implements ImportInvoicePort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly storage: DocumentStoragePort,
    private readonly aiExtraction: AiExtractionPort,
    private readonly supplierLookup: SupplierLookupPort,
    private readonly supplierHint: SupplierHintPort,
    private readonly organizationIdentityRead: OrganizationIdentityReadPort,
    private readonly fiscal: FiscalIdentityPort,
    private readonly smart: SmartReadingDeps | null = null,
  ) {}

  /**
   * Leitura determinística. `reading` = null quando nenhum layout serve (segue a IA); um layout
   * genérico (estrito) só conta se reconciliar ao cêntimo. `qr` = QR fiscal válido, mesmo sem layout.
   */
  private async readLocally(
    buffer: Buffer,
    mimeType: string,
  ): Promise<LocalReading> {
    const none: LocalReading = { reading: null, qr: null, qrType: null, qrNotes: [], otherQrs: [], timedOut: false, header: null };
    if (this.smart?.imageQr && mimeType.startsWith("image/")) return this.readImageQr(buffer, mimeType, none);
    if (!this.smart || mimeType !== "application/pdf") return none;
    const TIMED_OUT = Symbol("timeout");
    const t0 = Date.now();
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => setTimeout(() => resolve(TIMED_OUT), LOCAL_READ_TIMEOUT_MS).unref?.());
    const FAILED = Symbol("failed");
    const content = await Promise.race([
      this.smart.pdf.read(buffer, mimeType).catch((e: unknown) => {
        console.error("[invoices] leitura local do PDF falhou (segue pela IA):", e instanceof Error ? e.message : e);
        return FAILED;
      }),
      timeout,
    ]);
    if (content === TIMED_OUT) {
      console.warn(`[invoices] leitura local do PDF excedeu ${LOCAL_READ_TIMEOUT_MS} ms (segue pela IA, sem QR)`);
      return { ...none, timedOut: true };
    }
    // Falhar a ler o PDF (ex.: o processo de leitura sem memória) não é «não tem QR»: não se recusa por isso.
    if (content === FAILED) return { ...none, timedOut: true, readFailed: true };
    // Não abriu e tem dicionário de cifra: só abre com palavra-passe (os protegidos só contra edição abrem e leem-se).
    if (content === null && buffer.includes("/Encrypt")) throw new ProtectedPdfError();
    if (!content || typeof content === "symbol") return none;
    const readMs = Date.now() - t0;
    if (readMs > LOCAL_READ_TIMEOUT_MS / 2) console.warn(`[invoices] leitura local do PDF lenta: ${readMs} ms`);
    const { qr, issues } = readFiscalQr(content);
    const validQr = qr && !issues.some((i) => i.blocking) ? qr : null;
    const reading = readInvoice(content, this.smart.layouts);
    const layout = this.smart.layouts.find((l) => l.id === reading.layout);
    const accepted = reading.status !== "unsupported" && reading.lines.length > 0 && (!layout?.strict || reading.status === "ready");
    // O tipo do documento conta mesmo com totais do QR incoerentes (o campo D continua legível).
    return {
      reading: accepted ? reading : null,
      qr: validQr,
      qrType: qr?.documentType ?? null,
      qrNotes: issues.filter((i) => !i.blocking && i.code === "qr_multiple_documents"),
      otherQrs: validQr ? otherFiscalQrs(content, validQr) : [],
      timedOut: false,
      // O cabeçalho impresso (vencimento, nome) serve mesmo sem layout reconhecido (leitura só pelo QR).
      header: reading.header,
    };
  }

  /**
   * Fotografia (2026-12-13): só o QR da AT — não há texto para os modelos dos fornecedores. Uma falha a ler
   * a imagem não é «sem QR»: segue pela IA, como antes, e fica registada.
   */
  private async readImageQr(buffer: Buffer, mimeType: string, none: LocalReading): Promise<LocalReading> {
    const texts = await this.smart!.imageQr!.read(buffer, mimeType).catch((e: unknown) => {
      console.error("[invoices] leitura do QR da fotografia falhou (segue pela IA):", e instanceof Error ? e.message : e);
      return [] as string[];
    });
    if (!texts.length) return none;
    const content: PdfContent = { pages: [], qrCodes: texts.map((text) => ({ page: 1, text })) };
    const { qr, issues } = readFiscalQr(content);
    const validQr = qr && !issues.some((i) => i.blocking) ? qr : null;
    // QR da AT encontrado mas inválido/incoerente: não certifica nada — a revisão tem de saber porquê.
    const invalid = issues.find((i) => i.blocking && (i.code === "qr_invalid" || i.code === "qr_totals_inconsistent"));
    return {
      ...none,
      qr: validQr,
      qrType: qr?.documentType ?? null,
      qrNotes: [
        ...issues.filter((i) => !i.blocking && i.code === "qr_multiple_documents"),
        ...(invalid ? [{ code: "photo_qr_invalid" as const, blocking: false, detail: `A fotografia tem um QR da AT, mas não é válido (${invalid.detail}) — a fatura foi lida pela IA; confirme fornecedor, número e valores com o documento.` }] : []),
      ],
      otherQrs: validQr ? otherFiscalQrs(content, validQr) : [],
    };
  }

  /**
   * Logótipo da fatura para um fornecedor ainda sem logótipo (E3b): guardado no armazenamento da
   * organização e devolvido como sugestão — só fica no fornecedor se a pessoa confirmar. Nunca falha o import.
   */
  private async suggestLogo(command: ImportInvoiceCommand): Promise<{ url: string; width: number; height: number } | null> {
    if (!this.smart || command.mimeType !== "application/pdf") return null;
    try {
      const logo = await this.smart.pdf.extractLogo(command.fileBuffer);
      if (!logo) return null;
      const url = await this.storage.store(logo.png, "logo-fornecedor.png", "image/png", command.organizationId);
      return { url, width: logo.width, height: logo.height };
    } catch {
      return null;
    }
  }

  /** Categoria sugerida por linha (peça partilhada com «Ler linhas»). */
  private get categories(): LineCategorySuggester {
    return new LineCategorySuggester(this.smart?.classifyLines ?? null, this.smart?.recurrenceCategoryHint ?? null);
  }

  async execute(command: ImportInvoiceCommand): Promise<InvoiceImportResultDTO> {
    // 0. Mesmo ficheiro já importado → devolve o mesmo documento (sem nova extração paga nem cópia).
    const sha256 = createHash("sha256").update(command.fileBuffer).digest("hex");
    const sameFile = await this.invoiceRepo.findByFileHash(command.organizationId, sha256);
    if (sameFile) {
      return { invoice: toInvoiceDTO(sameFile), aiConfidence: sameFile.aiConfidence ?? 0, validationIssues: ["duplicate_invoice"], supplierMatch: null, extractedLines: [], reused: "same_file" };
    }

    // 1. Leitor determinístico primeiro (QR fiscal + texto do PDF, sem IA). O QR diz o tipo do documento:
    //    pró-formas, orçamentos, guias e recibos não são faturas → recusados antes de guardar o ficheiro.
    const t0 = Date.now();
    const { reading, qr, qrType, qrNotes, otherQrs, timedOut, header, readFailed } = await this.readLocally(command.fileBuffer, command.mimeType);
    // «O QR da AT manda»: sem conseguir ler o PDF, não se sabe se tem QR — falha (tenta mais tarde), sem IA.
    if (command.qrFirst && (readFailed || timedOut) && !command.allowAiWithoutQr) throw new Error("Não foi possível ler o PDF agora (tenta-se de novo mais tarde).");
    if (qrType && !(ACCEPTED_FISCAL_DOCUMENT_TYPES as readonly string[]).includes(qrType)) throw new NotAFiscalInvoiceError(qrType);
    // Emitido pela própria empresa (NIF certificado no QR): é uma venda — recusado antes de gravar ou chamar a IA.
    if (qr) {
      const own = await this.organizationIdentityRead.getNif(command.organizationId).catch(() => null);
      if (own && normalizeNif(qr.issuerNif) === normalizeNif(own)) throw new OwnCompanyDocumentError(qr.documentNumber);
    }

    // «O QR da AT manda» (fila e email): PDF sem QR → recusado, sem IA; com QR de um fornecedor conhecido
    // cujas linhas não fazem falta → lido só pelo QR, sem IA (decisão do utilizador, 2026-12-05).
    const isPdf = command.mimeType === "application/pdf";
    if (command.qrFirst && isPdf && this.smart && !reading && !qrType && !timedOut && !command.allowAiWithoutQr) throw new MissingFiscalQrError();
    let qrOnly: { supplierName: string } | null = null;
    let linesPending = false;
    let qrAfterAiFailure = false;
    let knownByNif: { nif: string; supplier: SupplierSummary | null } | undefined;
    if (command.qrFirst && !reading && qr) {
      const known = await this.supplierLookup.findByNif(command.organizationId, normalizeNif(qr.issuerNif)).catch(() => null);
      knownByNif = { nif: normalizeNif(qr.issuerNif), supplier: known };
      if (known) {
        const need = this.smart?.linesNeeded ? await this.smart.linesNeeded(command.organizationId, known).catch(() => true) : true;
        // As linhas fazem falta: com «linhas por ler», entra já pelo QR e lê-se a seguir em segundo plano.
        if (!need || this.smart?.linesPending) qrOnly = { supplierName: known.name };
        linesPending = need && !!this.smart?.linesPending;
      }
    }

    // Orçamento diário de IA: sem leitura determinística, a leitura pela IA tem de caber no limite do dia
    // (verificado antes de guardar o ficheiro — recusar não deixa nada para trás).
    if (!reading && !qrOnly && this.smart?.aiBudget) {
      const budget = await this.smart.aiBudget.consume(command.organizationId, "invoice_extraction");
      if (!budget.allowed) throw new AiBudgetExceededError(budget.limit);
    }

    // 2. Persist the original file
    const fileUrl = await this.storage.store(
      command.fileBuffer,
      command.filename,
      command.mimeType,
      command.organizationId,
    );

    // 3. Sem layout conhecido → IA (buffer enviado diretamente — sem URL público).
    let lineNotes: { code: string; blocking: boolean; detail: string }[] = [];
    let extraction: AiExtractionResult;
    // Documento de pagamento com vários QR fiscais (ex.: águas: água/saneamento + resíduos): uma só
    // fatura no emitente do 1.º, com a soma de todos (decisão do utilizador, 2026-10-26).
    const documentQrs = qr ? [qr, ...otherQrs.filter((o) => (ACCEPTED_FISCAL_DOCUMENT_TYPES as readonly string[]).includes(o.documentType ?? ""))] : [];
    const combined = documentQrs.length > 1;
    // Documento com várias faturas fiscais (ex.: águas): a leitura em segundo plano só conhece o QR guardado
    // (o 1.º) e trocaria as linhas da soma pelas de uma só fatura — fica com as bases de todos os QR.
    if (combined) linesPending = false;
    if (qrOnly && qr) {
      extraction = qrOnlyExtraction(documentQrs, { supplierName: qrOnly.supplierName, dueDate: header?.dueDate ?? null });
      lineNotes = [{ ...QR_ONLY_NOTE }];
    } else if (reading) {
      extraction = readingToExtraction(reading);
      // A leitura determinística só fechou com o 1.º QR: valores e linhas passam a ser os do documento todo.
      if (combined) extraction = enforceQrLines(applyQrToExtraction(extraction, documentQrs), documentQrs).extraction;
    } else {
      // Linhas da IA: quantidade × preço tem de dar o total impresso da linha (senão prevalece o total).
      const ai = await this.aiExtraction.extract(command.fileBuffer, command.mimeType).then(
        (raw) => ({ ok: true as const, raw }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      if (!ai.ok) {
        // Sem QR: nada a gravar — o ficheiro guardado sai e a mensagem exata segue para o ecrã/fila.
        if (!qr || !(ai.error instanceof AiReadingFailedError)) {
          await this.storage.delete(fileUrl).catch(() => undefined);
          throw ai.error;
        }
        // Com o QR da AT lido, a falha da IA não impede a fatura: entra pelo QR e as linhas leem-se depois.
        extraction = qrOnlyExtraction(documentQrs, { supplierName: knownByNif?.supplier?.name ?? null, dueDate: header?.dueDate ?? null });
        lineNotes = [qrOnlyAfterAiFailureNote(ai.error.message)];
        qrAfterAiFailure = true;
        if (!combined && this.smart?.linesPending) linesPending = true;
      } else {
      const raw = ai.raw;
      // A IA respondeu sem nada de uma fatura (fotografia sem documento, imagem ilegível): não se grava.
      if (!qr && isEmptyReading(raw)) {
        await this.storage.delete(fileUrl).catch(() => undefined);
        throw new NothingReadError();
      }
      const sanitized = sanitizeExtractedLines(raw.lines);
      // Com QR fiscal válido, identidade e totais vêm do QR (dado certificado), não da leitura da IA.
      extraction = qr ? applyQrToExtraction({ ...raw, lines: sanitized.lines }, documentQrs) : { ...raw, lines: sanitized.lines };
      lineNotes = sanitized.notes.map((n) => ({ code: n.code, blocking: false, detail: n.detail }));
      // «Linhas conferidas»: com QR, linhas da IA que não fecham com ele dão lugar às bases do QR por taxa.
      if (qr) {
        const enforced = enforceQrLines(extraction, documentQrs);
        extraction = enforced.extraction;
        if (enforced.note) {
          lineNotes = [{ code: "lines_replaced_by_qr", blocking: false, detail: enforced.note }];
          const rounding = qrPerLineVatRoundingNote(documentQrs);
          if (rounding) lineNotes.push(rounding);
        }
      }
      }
    }
    lineNotes.push(...qrNotes.map((n) => ({ code: n.code, blocking: false, detail: n.detail })));
    // Fotografia sem QR da AT legível, lida pela IA: o utilizador tem de saber que nada foi certificado.
    if (!qr && !qrAfterAiFailure && command.mimeType.startsWith("image/") && this.smart?.imageQr && !lineNotes.some((n) => n.code === "photo_qr_invalid")) {
      lineNotes.push({ code: "photo_without_qr", blocking: false, detail: "Não se encontrou o QR da AT na fotografia — lida pela IA. Confirme fornecedor, número e valores com o documento (uma fotografia mais próxima e nítida do QR evita isto)." });
    }
    // Data de emissão no futuro (QR adulterado, data mal lida ou fatura ainda não emitida): confirmar.
    const issued = extraction.issueDate ? new Date(extraction.issueDate).getTime() : NaN;
    if (Number.isFinite(issued) && issued > Date.now() + 36 * 3600_000) {
      lineNotes.push({ code: "issue_date_future", blocking: false, detail: `A data de emissão (${new Date(issued).toISOString().slice(0, 10)}) é no futuro — confirme-a com o documento.` });
    }
    if (timedOut) {
      lineNotes.push({ code: "local_read_timeout", blocking: false, detail: "A leitura do QR fiscal demorou demasiado — a fatura foi lida só pela IA. Confirme fornecedor, número e valores com o documento." });
    }
    const readMs = Date.now() - t0;

    // 4. As outras faturas do documento ficam nas notas (número, emitente, valor) — para a contabilidade.
    let invoiceNotes: string | null = null;
    if (combined) {
      const parts: string[] = [];
      for (const o of documentQrs.slice(1)) {
        const issuer = await this.supplierLookup.findByNif(command.organizationId, normalizeNif(o.issuerNif)).catch(() => null);
        parts.push(`${o.documentNumber} de ${issuer?.name ?? "outro emitente"} (NIF ${o.issuerNif}, ${(o.totalCents / 100).toFixed(2).replace(".", ",")} €)`);
      }
      invoiceNotes = `Documento de pagamento com ${documentQrs.length} faturas fiscais, lançado como uma só (total do débito). Inclui a fatura ${parts.join(", ")}.`;
    }

    const primary = await this.buildDraft(command, { extraction, reading, qr, lineNotes, fileUrl, sha256, readMs, primary: true, invoiceNotes, qrOnly: !!qrOnly || qrAfterAiFailure, ...(knownByNif && { knownByNif }) });
    if (primary.reused) await this.storage.delete(fileUrl).catch(() => undefined);
    if (linesPending && !primary.reused && this.smart?.linesPending) {
      // Se a marca falhar, a fatura fica como «só QR» (com «Ler linhas» à mão): nunca falha a importação.
      const marked = await this.smart.linesPending.mark(command.organizationId, primary.invoice.id).then(() => true, () => false);
      if (marked) return { ...primary, linesPending: true };
    }
    return primary;
  }

  /** Fornecedor, validações, identidade fiscal e rascunho de UMA fatura lida (a 1.ª do PDF ou outra pelo seu QR). */
  private async buildDraft(
    command: ImportInvoiceCommand,
    ctx: {
      extraction: AiExtractionResult;
      reading: InvoiceReading | null;
      qr: FiscalQr | null;
      lineNotes: { code: string; blocking: boolean; detail: string }[];
      fileUrl: string;
      sha256: string;
      readMs: number;
      /** A 1.ª fatura do PDF: fica com o hash do ficheiro, a IA (se houve) e o logótipo. */
      primary: boolean;
      /** Lida só pelo QR («o QR da AT manda»): determinística, sem IA. */
      qrOnly?: boolean;
      /** Fornecedor já procurado pelo NIF nesta importação (não se repete a consulta). */
      knownByNif?: { nif: string; supplier: SupplierSummary | null };
      /** Fornecedores das outras faturas do mesmo documento de pagamento (categoria de recurso). */
      documentSupplierIds?: string[];
      /** Notas da fatura (ex.: as outras faturas do mesmo documento de pagamento). */
      invoiceNotes?: string | null;
    },
  ): Promise<InvoiceImportResultDTO> {
    const { extraction, reading, qr, lineNotes, fileUrl, sha256, readMs } = ctx;
    // 2b. Guard: the AI sometimes reads our own company's details off the
    // invoice (billing/"cliente" section) instead of the actual issuer's —
    // never let our own NIF end up as the supplier of an imported invoice,
    // regardless of which legal name the organization is currently trading
    // under (the NIF is what stays constant across a company name change).
    const ownNif = await this.organizationIdentityRead.getNif(command.organizationId);
    const extractedIsOwnCompany =
      !!ownNif && !!extraction.supplierNif && normalizeNif(extraction.supplierNif) === normalizeNif(ownNif);
    const supplierNif = extractedIsOwnCompany ? null : extraction.supplierNif;
    const supplierName = extractedIsOwnCompany ? null : extraction.supplierName;

    // 3. Look up supplier — 3-step chain:
    //    a) NIF exacto (normalizado) → b) hint de confirmação anterior → c) fuzzy por nome
    let supplierMatch: SupplierSummary | null = null;
    let supplierMatchMethod: "nif" | "hint" | "fuzzy" | null = null;

    if (supplierNif) {
      const nif = normalizeNif(supplierNif);
      supplierMatch = ctx.knownByNif?.nif === nif ? ctx.knownByNif.supplier : await this.supplierLookup.findByNif(command.organizationId, nif);
      if (supplierMatch) supplierMatchMethod = "nif";
    }

    if (!supplierMatch && supplierName) {
      const normalizedName = normalizeSupplierName(supplierName);
      if (normalizedName) {
        supplierMatch = await this.supplierHint.findByNormalizedName(command.organizationId, normalizedName);
        if (supplierMatch) supplierMatchMethod = "hint";
      }
    }

    if (!supplierMatch && supplierName) {
      const allSuppliers = await this.supplierLookup.findAll(command.organizationId);
      let bestScore = 0;
      let bestSupplier: SupplierSummary | null = null;
      for (const s of allSuppliers) {
        const score = supplierNameSimilarity(supplierName, s.name);
        if (score > bestScore) {
          bestScore = score;
          bestSupplier = s;
        }
      }
      if (bestScore >= FUZZY_MATCH_THRESHOLD && bestSupplier) {
        supplierMatch = bestSupplier;
        supplierMatchMethod = "fuzzy";
      }
    }

    // 3b. Com QR, o NIF do emitente é certificado: um fornecedor achado pela dica ou pelo nome com
    //     outro NIF não é este emitente (ex.: «Águas e Energia do Porto» → «Goldenergy»). Fica sem
    //     fornecedor (a revisão propõe criá-lo com o NIF do QR); se essa ficha tiver o NIF da própria
    //     empresa (o cliente da fatura), avisa — a ficha está errada.
    let supplierRecordHasOwnNif = false;
    if (qr && supplierMatch && supplierMatchMethod !== "nif" && supplierMatch.nif && normalizeNif(supplierMatch.nif) !== normalizeNif(qr.issuerNif)) {
      const recordNif = normalizeNif(supplierMatch.nif);
      supplierRecordHasOwnNif =
        (!!ownNif && recordNif === normalizeNif(ownNif)) || (!!qr.buyerNif && recordNif === normalizeNif(qr.buyerNif));
      supplierMatch = null;
      supplierMatchMethod = null;
    }

    // 4. Collect validation issues
    const validationIssues = [...extraction.validationIssues];
    if (extractedIsOwnCompany) validationIssues.push("supplier_is_own_company");
    if (supplierRecordHasOwnNif) validationIssues.push("supplier_record_has_own_nif");

    // Duplicate check — warn only, don't block (user can correct in review).
    // Prefer the resolved supplier (reliable regardless of whether the AI
    // extracted a NIF this time — e.g. supplier matched by hint/fuzzy name);
    // fall back to supplierNif (sanitized — null when extractedIsOwnCompany,
    // so we never check duplicates against our own company's NIF).
    if (extraction.invoiceNumber) {
      const duplicate = supplierMatch
        ? await this.invoiceRepo.findDuplicate(command.organizationId, extraction.invoiceNumber, supplierMatch.id)
        : supplierNif
          ? await this.invoiceRepo.findDuplicateByNif(command.organizationId, extraction.invoiceNumber, supplierNif)
          : null;
      if (duplicate) validationIssues.push("duplicate_invoice");
    }

    if (!extraction.dueDate) {
      validationIssues.push("no_due_date");
    }
    // A escolha explícita do utilizador (feita antes do upload) tem sempre
    // prioridade sobre a deteção automática da IA.
    const documentType = command.documentType ?? extraction.documentType ?? "invoice";
    if (command.documentType === undefined && extraction.documentType === "credit_note") {
      // Só força revisão quando foi a IA a decidir — se o utilizador já
      // escolheu explicitamente, não há nada de novo para rever aqui.
      validationIssues.push("credit_note_detected");
    }
    if (!supplierMatch) {
      validationIssues.push("no_supplier_match");
    } else if (supplierMatchMethod === "fuzzy") {
      // Fuzzy match should be reviewed — hint matches (from prior confirmations) are reliable
      validationIssues.push("supplier_matched_by_name");
    }
    if (extraction.confidence < AI_CONFIDENCE_REVIEW_THRESHOLD) {
      validationIssues.push("low_ai_confidence");
    }
    if (
      extraction.subtotalWithoutVat !== null &&
      extraction.vatAmount !== null &&
      extraction.totalWithVat !== null
    ) {
      const diff = Math.abs(
        extraction.subtotalWithoutVat + extraction.vatAmount - extraction.totalWithVat,
      );
      if (diff > VALUE_DISCREPANCY_MARGIN_CENTS) {
        validationIssues.push("value_discrepancy");
      }
    }

    // Identidade fiscal partilhada (task v1.2 §1.2): o mesmo documento já lançado no Financeiro não gera
    // novo rascunho — devolve-se o original; só no Stock → o rascunho oferece completar o existente.
    const fiscalCheck = await this.fiscal.check(command.organizationId, {
      legalEntityId: null,
      supplierNif: supplierNif ?? supplierMatch?.nif ?? null,
      documentType: command.documentType ?? extraction.documentType ?? "invoice",
      invoiceNumber: extraction.invoiceNumber ?? null,
      atcud: reading?.header.atcud ?? qr?.atcud ?? null,
    });
    if (fiscalCheck.kind === "existing_finance" && fiscalCheck.existingInvoiceId) {
      const original = await this.invoiceRepo.findById(command.organizationId, fiscalCheck.existingInvoiceId);
      if (original) {
        return { invoice: toInvoiceDTO(original), aiConfidence: extraction.confidence, validationIssues: ["duplicate_invoice"], supplierMatch: null, extractedLines: [], reused: "same_fiscal_identity", fiscal: { kind: fiscalCheck.kind, existingInvoiceId: original.id, identityId: fiscalCheck.identityId } };
      }
    }
    if (fiscalCheck.kind === "existing_stock_only") validationIssues.push("exists_in_stock");
    if (fiscalCheck.kind === "possible_duplicate") validationIssues.push("possible_duplicate");
    // Número mal lido (ex.: «20251022601» em vez de «02051202601») escapa às verificações por número:
    // o mesmo fornecedor, data e total já lançados noutra fatura → «possível duplicado», para comparar.
    if (!validationIssues.includes("duplicate_invoice") && !validationIssues.includes("possible_duplicate") && extraction.issueDate && extraction.totalWithVat) {
      const sameAmount = await this.invoiceRepo.findSameDateAndTotal(command.organizationId, {
        supplierId: supplierMatch?.id ?? null,
        supplierNif: supplierNif ?? null,
        invoiceDate: extraction.issueDate,
        totalWithVat: extraction.totalWithVat,
        documentType: command.documentType ?? extraction.documentType ?? "invoice",
      });
      if (sameAmount) validationIssues.push("possible_duplicate");
    }
    if (fiscalCheck.kind === "incomplete") {
      // NIF lido com dígito de controlo errado: dizê-lo (não é falta de NIF nem de país).
      validationIssues.push(fiscalCheck.missing.includes("issuer_tax_id_invalid") ? "supplier_nif_invalid" : "fiscal_identity_incomplete");
    }

    // Quantidade/preço corrigidos por ordem de grandeza (separador decimal): fica «para rever».
    if (lineNotes.some((n) => n.code === "quantity_scale_corrected" || n.code === "unit_price_scale_corrected")) validationIssues.push("quantity_scale_corrected");
    const requiresReview = validationIssues.length > 0;

    // 5. Apply supplier defaults if found
    const costCenterGroupId = supplierMatch?.defaultCostCenterGroupId ?? null;
    const costCenterCategoryId = supplierMatch?.defaultCostCenterCategoryId ?? null;
    const financialType = supplierMatch?.defaultFinancialType ?? null;

    // 6. Create draft invoice (supplier defaults embedded at creation time)
    const source = command.mimeType === "application/pdf" ? "pdf_import" : "image_import";
    const finalInvoice = Invoice.createFromImport({
      supplierId: supplierMatch?.id ?? null,
      // Faturas lidas só do QR não trazem o nome do emitente: vale o da ficha encontrada pelo NIF.
      supplierName: supplierName ?? supplierMatch?.name ?? "Fornecedor desconhecido",
      supplierNifSnapshot: supplierNif ?? null,
      invoiceNumber: extraction.invoiceNumber ?? "",
      invoiceDate: extraction.issueDate ?? new Date(),
      dueDate: extraction.dueDate ?? null,
      subtotalWithoutVat: extraction.subtotalWithoutVat ?? 0,
      totalVat: extraction.vatAmount ?? 0,
      totalWithVat: extraction.totalWithVat ?? 0,
      documentType,
      source,
      attachmentUrl: fileUrl,
      aiConfidence: extraction.confidence,
      requiresReview,
      costCenterGroupId,
      costCenterCategoryId,
      financialType,
      currency: extraction.currency ?? "EUR",
      notes: ctx.invoiceNotes ?? null,
    });

    await this.invoiceRepo.save(command.organizationId, finalInvoice);
    if (ctx.primary) await this.invoiceRepo.setFileHash(command.organizationId, finalInvoice.id, sha256);
    if (this.smart && (reading || qr)) {
      // Evidência da leitura: se falhar, a importação continua (o rascunho já está gravado).
      await this.smart.readingWrite.save(command.organizationId, finalInvoice.id, { fiscalQr: (reading?.qr ?? qr)?.fields ?? null, source: reading || ctx.qrOnly || !ctx.primary ? "deterministic" : "ai" }).catch(() => undefined);
    }
    // Lida só pelo QR: as linhas são as bases por taxa — não há nada para a IA classificar; fica a
    // categoria habitual do fornecedor (o recurso de sempre). Poupa a chamada à IA e o tempo.
    const classifications = await this.categories.suggest(command.organizationId, supplierMatch, extraction, {
      qrOnly: !!ctx.qrOnly,
      documentSupplierIds: ctx.documentSupplierIds ?? [],
    });
    // Fila e email («o QR da AT manda»): sem sugestão de logótipo — era só para a revisão da página anterior e
    // custava mais um processo de leitura do PDF por fatura.
    const logoSuggestion = !ctx.primary || supplierMatch?.logoUrl || command.qrFirst ? null : await this.suggestLogo(command);
    const byIndex = new Map(classifications.map((c) => [c.index, c]));

    return {
      invoice: toInvoiceDTO(finalInvoice),
      aiConfidence: extraction.confidence,
      validationIssues,
      supplierMatch: supplierMatch
        ? {
            id: supplierMatch.id,
            name: supplierMatch.name,
            nif: supplierMatch.nif,
            defaultCostCenterGroupId: supplierMatch.defaultCostCenterGroupId,
            defaultCostCenterCategoryId: supplierMatch.defaultCostCenterCategoryId,
            defaultFinancialType: supplierMatch.defaultFinancialType,
          }
        : null,
      extractedLines: extraction.lines.map((l, i) => ({
        ...(l.meta && { meta: l.meta }),
        ...(byIndex.has(i) && {
          suggestedCostCenterCategoryId: byIndex.get(i)!.categoryId,
          classificationSource: byIndex.get(i)!.source,
          classificationEvidence: byIndex.get(i)!.evidence,
          ...(byIndex.get(i)!.conflict && { classificationConflict: true }),
        }),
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
      })),
      ...(extraction.amounts && { extractedAmounts: extraction.amounts }),
      ...(this.smart && {
        reading: {
          source: reading || ctx.qrOnly || !ctx.primary ? ("deterministic" as const) : ("ai" as const),
          layout: reading?.layout ?? null,
          qrRead: !!(reading?.qr ?? qr),
          status: reading?.status ?? (ctx.primary ? ("unsupported" as const) : ("needs_attention" as const)),
          issues: [...(reading?.issues ?? lineNotes), ...(qr ? buyerNifNotes(qr.buyerNif, ownNif) : [])],
          aiCalls: reading || ctx.qrOnly || !ctx.primary ? 0 : 1,
          ms: readMs,
        },
      }),
      ...(logoSuggestion && { logoSuggestion }),
      fiscal: {
        kind: fiscalCheck.kind,
        ...(fiscalCheck.kind === "existing_stock_only" && { identityId: fiscalCheck.identityId }),
        ...(fiscalCheck.kind === "possible_duplicate" && { candidates: fiscalCheck.candidates }),
        ...(fiscalCheck.kind === "incomplete" && { missing: fiscalCheck.missing }),
      },
    };
  }
}
