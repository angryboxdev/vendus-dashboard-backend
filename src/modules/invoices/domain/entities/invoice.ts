/** Marca na nota de pagamento de uma fatura paga pela conciliação bancária (permite desfazer só essas). */
export const BANK_PAYMENT_NOTE = "Pago pela conciliação bancária";

export type InvoiceStatus =
  | "draft_ai"
  | "pending_review"
  | "pending"
  | "paid"
  | "overdue"
  | "cancelled"
  | "review";

/**
 * Documento de cobrança do Estado registado como obrigação (E3b-2): sem IVA (não aplicável), sem linhas
 * nem Stock; a referência de pagamento e o período identificam-no.
 */
export interface InvoiceObligation {
  kind: "tax_obligation" | "contribution_obligation";
  paymentReference: string | null;
  mbEntity: string | null;
  /** «AAAA-MM» */
  period: string | null;
}

export type ReconciliationStatus = "none" | "pending_reconciliation" | "partially_reconciled" | "reconciled";

/** Modo de classificação financeira (F2 §2.2): simple = «Única», detailed = «Por artigo», by_values = «Por valores». */
export type LineDetailMode = "simple" | "detailed" | "by_values";
export const LINE_DETAIL_MODES: LineDetailMode[] = ["simple", "detailed", "by_values"];

export const RECONCILIATION_STATUSES: ReconciliationStatus[] = ["none", "pending_reconciliation", "partially_reconciled", "reconciled"];

export type InvoiceLineType =
  | "stock_purchase"
  | "operational_expense"
  | "fixed_cost"
  | "variable_cost"
  | "tax"
  | "bank_fee"
  | "salary"
  | "internal_transfer"
  | "service"
  | "mixed"
  | "other";

export type InvoiceSource = "manual" | "pdf_import" | "image_import";
/** Meio de um pagamento registado à mão (ADR-0047): `company_account` espera pelo extrato; `off_bank` é final. */
export type PaymentChannel = "company_account" | "off_bank";

/** Fatura = aumenta o valor devido ao fornecedor. Nota de crédito = reduz (totais guardados sempre negativos, ver normalizeAmountSign). */
export type InvoiceDocumentType = "invoice" | "credit_note";

export type AiExtractionStatus = "processing" | "done" | "failed";

/**
 * Módulo Stock (Compra por rever) — decisão de impacto físico. `auto` é o
 * default: a categoria/subcategoria da linha e a preferência do fornecedor
 * decidem (nunca o Centro de Custo). `force_skip` exige motivo sempre que a
 * categoria/fornecedor normalmente geraria revisão (protege contra
 * desativar stock por acidente); `force_create` nunca exige motivo.
 */
export type StockReviewOverride = "auto" | "force_create" | "force_skip";

export const STOCK_REVIEW_OVERRIDES: StockReviewOverride[] = ["auto", "force_create", "force_skip"];

export const INVOICE_STATUSES: InvoiceStatus[] = [
  "draft_ai", "pending_review", "pending", "paid", "overdue", "cancelled", "review",
];

export const INVOICE_LINE_TYPES: InvoiceLineType[] = [
  "stock_purchase", "operational_expense", "fixed_cost", "variable_cost",
  "tax", "bank_fee", "salary", "internal_transfer", "service", "mixed", "other",
];

interface InvoiceProps {
  id: string;
  supplierId: string | null;
  supplierName: string;
  supplierNifSnapshot: string | null;
  invoiceNumber: string;
  invoiceDate: Date;
  dueDate: Date | null;
  paidAt: Date | null;
  isDirectDebit: boolean;
  directDebitDate: Date | null;
  subtotalWithoutVat: number;
  totalVat: number;
  totalWithVat: number;
  documentType: InvoiceDocumentType;
  status: InvoiceStatus;
  reconciliationStatus: ReconciliationStatus;
  lineDetailMode: LineDetailMode;
  paymentBankAccountId: string | null;
  paymentMethod: string | null;
  paymentNotes: string | null;
  competenceDate: Date | null;
  notes: string | null;
  attachmentUrl: string | null;
  source: InvoiceSource;
  aiExtractionStatus: AiExtractionStatus | null;
  aiConfidence: number | null;
  requiresReview: boolean;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  financialType: string | null;
  affectsDre: boolean;
  affectsCashflow: boolean;
  affectsProfitability: boolean;
  currency: string;
  stockReviewOverride: StockReviewOverride;
  stockReviewOverrideReason: string | null;
  /** E3b-2: documento de cobrança (Finanças / Segurança Social) — null = fatura de compra. */
  obligation?: InvoiceObligation | null;
  /** F3c: `stock` = importada diretamente no Stock (rascunho aguarda lançamento no Financeiro). */
  importOrigin?: "stock" | null;
  /** Faturas por email: `email` = recebida por email. Gravada à parte (`setIntakeSource`). */
  intakeSource?: "email" | null;
  /** Documento de pagamento com várias faturas fiscais (ex.: águas + resíduos): as faturas do mesmo documento partilham este id. Gravado à parte (`setPaymentGroup`). */
  paymentGroupId?: string | null;
  /** Fase 1 (ADR-0047): soma dos pagamentos PARCIAIS registados à mão (cêntimos). Null = nenhum. */
  manualPaidCents?: number | null;
  /** Fase 1 (ADR-0047): meio do pagamento à mão — conta da empresa (espera pelo banco) ou fora do banco. */
  paymentChannel?: PaymentChannel | null;
  /** Só leitura (gravado à parte por `InvoiceReadingWritePort`): `deterministic` = QR/modelo, `ai` = IA. */
  readingSource?: "deterministic" | "ai" | null;
  /** Só leitura: campos do QR fiscal AT tal como lidos (evidência). */
  fiscalQrFields?: Record<string, string> | null;
  /** Só leitura: número de lançamento, sequencial por empresa (atribuído pela base de dados ao inserir). */
  entryNumber?: number | null;
  createdAt: Date;
  updatedAt: Date;
  /** Versão para bloqueio otimista (F1 §1.4) — incrementada pelo repositório a cada escrita. */
  version?: number;
}

export interface UpdateInvoiceData {
  supplierId?: string | null;
  supplierName?: string;
  supplierNifSnapshot?: string | null;
  invoiceNumber?: string;
  invoiceDate?: Date;
  dueDate?: Date | null;
  isDirectDebit?: boolean;
  directDebitDate?: Date | null;
  subtotalWithoutVat?: number;
  totalVat?: number;
  totalWithVat?: number;
  documentType?: InvoiceDocumentType;
  notes?: string | null;
  attachmentUrl?: string | null;
  costCenterGroupId?: string | null;
  costCenterCategoryId?: string | null;
  financialType?: string | null;
  affectsDre?: boolean;
  affectsCashflow?: boolean;
  affectsProfitability?: boolean;
  currency?: string;
  competenceDate?: Date | null;
  stockReviewOverride?: StockReviewOverride;
  stockReviewOverrideReason?: string | null;
}

export interface ConfirmImportData {
  supplierId?: string | null;
  supplierName?: string;
  supplierNifSnapshot?: string | null;
  invoiceNumber?: string;
  invoiceDate?: Date;
  dueDate?: Date | null;
  isDirectDebit?: boolean;
  directDebitDate?: Date | null;
  subtotalWithoutVat?: number;
  totalVat?: number;
  totalWithVat?: number;
  documentType?: InvoiceDocumentType;
  notes?: string | null;
  costCenterGroupId?: string | null;
  costCenterCategoryId?: string | null;
  financialType?: string | null;
  affectsDre?: boolean;
  affectsCashflow?: boolean;
  affectsProfitability?: boolean;
  currency?: string;
  stockReviewOverride?: StockReviewOverride;
  stockReviewOverrideReason?: string | null;
}

export class Invoice {
  readonly id: string;
  readonly supplierId: string | null;
  readonly supplierName: string;
  readonly supplierNifSnapshot: string | null;
  readonly invoiceNumber: string;
  readonly invoiceDate: Date;
  readonly dueDate: Date | null;
  readonly paidAt: Date | null;
  readonly isDirectDebit: boolean;
  readonly directDebitDate: Date | null;
  readonly subtotalWithoutVat: number;
  readonly totalVat: number;
  readonly totalWithVat: number;
  readonly documentType: InvoiceDocumentType;
  readonly status: InvoiceStatus;
  readonly reconciliationStatus: ReconciliationStatus;
  readonly lineDetailMode: LineDetailMode;
  readonly paymentBankAccountId: string | null;
  readonly paymentMethod: string | null;
  readonly paymentNotes: string | null;
  readonly competenceDate: Date | null;
  readonly notes: string | null;
  readonly attachmentUrl: string | null;
  readonly source: InvoiceSource;
  readonly aiExtractionStatus: AiExtractionStatus | null;
  readonly aiConfidence: number | null;
  readonly requiresReview: boolean;
  readonly costCenterGroupId: string | null;
  readonly costCenterCategoryId: string | null;
  readonly financialType: string | null;
  readonly affectsDre: boolean;
  readonly affectsCashflow: boolean;
  readonly affectsProfitability: boolean;
  readonly currency: string;
  readonly stockReviewOverride: StockReviewOverride;
  readonly stockReviewOverrideReason: string | null;
  readonly obligation: InvoiceObligation | null;
  readonly importOrigin: "stock" | null;
  readonly intakeSource: "email" | null;
  readonly paymentGroupId: string | null;
  readonly manualPaidCents: number | null;
  readonly paymentChannel: PaymentChannel | null;
  readonly readingSource: "deterministic" | "ai" | null;
  readonly fiscalQrFields: Record<string, string> | null;
  readonly entryNumber: number | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly version: number;

  private constructor(props: InvoiceProps) {
    this.id = props.id;
    this.supplierId = props.supplierId;
    this.supplierName = props.supplierName;
    this.supplierNifSnapshot = props.supplierNifSnapshot;
    this.invoiceNumber = props.invoiceNumber;
    this.invoiceDate = props.invoiceDate;
    this.dueDate = props.dueDate;
    this.paidAt = props.paidAt;
    this.isDirectDebit = props.isDirectDebit;
    this.directDebitDate = props.directDebitDate;
    this.subtotalWithoutVat = props.subtotalWithoutVat;
    this.totalVat = props.totalVat;
    this.totalWithVat = props.totalWithVat;
    this.documentType = props.documentType;
    this.status = props.status;
    this.reconciliationStatus = props.reconciliationStatus;
    this.lineDetailMode = props.lineDetailMode;
    this.paymentBankAccountId = props.paymentBankAccountId;
    this.paymentMethod = props.paymentMethod;
    this.paymentNotes = props.paymentNotes;
    this.competenceDate = props.competenceDate;
    this.notes = props.notes;
    this.attachmentUrl = props.attachmentUrl;
    this.source = props.source;
    this.aiExtractionStatus = props.aiExtractionStatus;
    this.aiConfidence = props.aiConfidence;
    this.requiresReview = props.requiresReview;
    this.costCenterGroupId = props.costCenterGroupId;
    this.costCenterCategoryId = props.costCenterCategoryId;
    this.financialType = props.financialType;
    this.affectsDre = props.affectsDre;
    this.affectsCashflow = props.affectsCashflow;
    this.affectsProfitability = props.affectsProfitability;
    this.currency = props.currency;
    this.stockReviewOverride = props.stockReviewOverride;
    this.stockReviewOverrideReason = props.stockReviewOverrideReason;
    this.obligation = props.obligation ?? null;
    this.importOrigin = props.importOrigin ?? null;
    this.intakeSource = props.intakeSource ?? null;
    this.paymentGroupId = props.paymentGroupId ?? null;
    this.manualPaidCents = props.manualPaidCents ?? null;
    this.paymentChannel = props.paymentChannel ?? null;
    this.readingSource = props.readingSource ?? null;
    this.fiscalQrFields = props.fiscalQrFields ?? null;
    this.entryNumber = props.entryNumber ?? null;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
    this.version = props.version ?? 1;
  }

  // ── Factories ──────────────────────────────────────────────────────────────

  static create(props: {
    supplierId?: string | null;
    supplierName: string;
    invoiceNumber: string;
    invoiceDate: Date;
    dueDate?: Date | null;
    isDirectDebit?: boolean;
    directDebitDate?: Date | null;
    subtotalWithoutVat: number;
    totalVat: number;
    totalWithVat: number;
    documentType?: InvoiceDocumentType;
    notes?: string | null;
    attachmentUrl?: string | null;
    costCenterGroupId?: string | null;
    costCenterCategoryId?: string | null;
    financialType?: string | null;
    affectsDre?: boolean;
    affectsCashflow?: boolean;
    affectsProfitability?: boolean;
    currency?: string;
    competenceDate?: Date | null;
    lineDetailMode?: LineDetailMode;
    stockReviewOverride?: StockReviewOverride;
    stockReviewOverrideReason?: string | null;
  }): Invoice {
    const now = new Date();
    const documentType = props.documentType ?? "invoice";
    return new Invoice({
      id: crypto.randomUUID(),
      supplierId: props.supplierId ?? null,
      supplierName: props.supplierName.trim(),
      supplierNifSnapshot: null,
      invoiceNumber: props.invoiceNumber.trim(),
      invoiceDate: props.invoiceDate,
      dueDate: props.dueDate ?? null,
      paidAt: null,
      isDirectDebit: props.isDirectDebit ?? false,
      directDebitDate: props.directDebitDate ?? null,
      subtotalWithoutVat: Invoice.normalizeAmountSign(props.subtotalWithoutVat, documentType),
      totalVat: Invoice.normalizeAmountSign(props.totalVat, documentType),
      totalWithVat: Invoice.normalizeAmountSign(props.totalWithVat, documentType),
      documentType,
      status: "pending",
      reconciliationStatus: "none",
      lineDetailMode: props.lineDetailMode ?? "simple",
      paymentBankAccountId: null,
      paymentMethod: null,
      paymentNotes: null,
      competenceDate: props.competenceDate ?? null,
      notes: props.notes ?? null,
      attachmentUrl: props.attachmentUrl ?? null,
      source: "manual",
      aiExtractionStatus: null,
      aiConfidence: null,
      requiresReview: false,
      costCenterGroupId: props.costCenterGroupId ?? null,
      costCenterCategoryId: props.costCenterCategoryId ?? null,
      financialType: props.financialType ?? null,
      affectsDre: props.affectsDre ?? true,
      affectsCashflow: props.affectsCashflow ?? true,
      affectsProfitability: props.affectsProfitability ?? false,
      currency: props.currency ?? "EUR",
      stockReviewOverride: props.stockReviewOverride ?? "auto",
      stockReviewOverrideReason: props.stockReviewOverrideReason ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static createFromImport(props: {
    supplierId?: string | null;
    supplierName: string;
    supplierNifSnapshot?: string | null;
    invoiceNumber: string;
    invoiceDate: Date;
    dueDate?: Date | null;
    subtotalWithoutVat: number;
    totalVat: number;
    totalWithVat: number;
    documentType?: InvoiceDocumentType;
    source: InvoiceSource;
    attachmentUrl?: string | null;
    aiConfidence: number;
    requiresReview: boolean;
    costCenterGroupId?: string | null;
    costCenterCategoryId?: string | null;
    financialType?: string | null;
    currency?: string;
    obligation?: InvoiceObligation | null;
    /** Ex.: documento de pagamento com várias faturas fiscais lançado como uma só — as outras ficam aqui. */
    notes?: string | null;
  }): Invoice {
    const now = new Date();
    const documentType = props.documentType ?? "invoice";
    return new Invoice({
      id: crypto.randomUUID(),
      supplierId: props.supplierId ?? null,
      supplierName: props.supplierName.trim(),
      supplierNifSnapshot: props.supplierNifSnapshot ?? null,
      invoiceNumber: props.invoiceNumber.trim(),
      invoiceDate: props.invoiceDate,
      dueDate: props.dueDate ?? null,
      paidAt: null,
      isDirectDebit: false,
      directDebitDate: null,
      subtotalWithoutVat: Invoice.normalizeAmountSign(props.subtotalWithoutVat, documentType),
      totalVat: Invoice.normalizeAmountSign(props.totalVat, documentType),
      totalWithVat: Invoice.normalizeAmountSign(props.totalWithVat, documentType),
      documentType,
      status: "draft_ai",
      reconciliationStatus: "none",
      lineDetailMode: "simple",
      paymentBankAccountId: null,
      paymentMethod: null,
      paymentNotes: null,
      competenceDate: null,
      notes: props.notes ?? null,
      attachmentUrl: props.attachmentUrl ?? null,
      source: props.source,
      aiExtractionStatus: "done",
      aiConfidence: props.aiConfidence,
      requiresReview: props.requiresReview,
      costCenterGroupId: props.costCenterGroupId ?? null,
      costCenterCategoryId: props.costCenterCategoryId ?? null,
      financialType: props.financialType ?? null,
      affectsDre: true,
      affectsCashflow: true,
      affectsProfitability: false,
      currency: props.currency ?? "EUR",
      stockReviewOverride: "auto",
      stockReviewOverrideReason: null,
      obligation: props.obligation ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: InvoiceProps): Invoice {
    return new Invoice(props);
  }

  // ── Commands ───────────────────────────────────────────────────────────────

  update(data: UpdateInvoiceData): Invoice {
    const p = this.toProps();
    if (data.supplierId !== undefined) p.supplierId = data.supplierId;
    if (data.supplierName !== undefined) p.supplierName = data.supplierName.trim();
    if (data.supplierNifSnapshot !== undefined) p.supplierNifSnapshot = data.supplierNifSnapshot;
    if (data.invoiceNumber !== undefined) p.invoiceNumber = data.invoiceNumber.trim();
    if (data.invoiceDate !== undefined) p.invoiceDate = data.invoiceDate;
    if (data.dueDate !== undefined) p.dueDate = data.dueDate;
    if (data.isDirectDebit !== undefined) p.isDirectDebit = data.isDirectDebit;
    if (data.directDebitDate !== undefined) p.directDebitDate = data.directDebitDate;
    if (data.subtotalWithoutVat !== undefined) p.subtotalWithoutVat = data.subtotalWithoutVat;
    if (data.totalVat !== undefined) p.totalVat = data.totalVat;
    if (data.totalWithVat !== undefined) p.totalWithVat = data.totalWithVat;
    if (data.documentType !== undefined) p.documentType = data.documentType;
    if (data.notes !== undefined) p.notes = data.notes;
    if (data.attachmentUrl !== undefined) p.attachmentUrl = data.attachmentUrl;
    if (data.costCenterGroupId !== undefined) p.costCenterGroupId = data.costCenterGroupId;
    if (data.costCenterCategoryId !== undefined) p.costCenterCategoryId = data.costCenterCategoryId;
    if (data.financialType !== undefined) p.financialType = data.financialType;
    if (data.affectsDre !== undefined) p.affectsDre = data.affectsDre;
    if (data.affectsCashflow !== undefined) p.affectsCashflow = data.affectsCashflow;
    if (data.affectsProfitability !== undefined) p.affectsProfitability = data.affectsProfitability;
    if (data.currency !== undefined) p.currency = data.currency;
    if (data.competenceDate !== undefined) p.competenceDate = data.competenceDate;
    if (data.stockReviewOverride !== undefined) p.stockReviewOverride = data.stockReviewOverride;
    if (data.stockReviewOverrideReason !== undefined) p.stockReviewOverrideReason = data.stockReviewOverrideReason;
    p.subtotalWithoutVat = Invoice.normalizeAmountSign(p.subtotalWithoutVat, p.documentType);
    p.totalVat = Invoice.normalizeAmountSign(p.totalVat, p.documentType);
    p.totalWithVat = Invoice.normalizeAmountSign(p.totalWithVat, p.documentType);
    p.updatedAt = new Date();
    return new Invoice(p);
  }

  confirmImport(data: ConfirmImportData): Invoice {
    const p = this.toProps();
    if (data.supplierId !== undefined) p.supplierId = data.supplierId;
    if (data.supplierName !== undefined) p.supplierName = data.supplierName.trim();
    if (data.supplierNifSnapshot !== undefined) p.supplierNifSnapshot = data.supplierNifSnapshot;
    if (data.invoiceNumber !== undefined) p.invoiceNumber = data.invoiceNumber.trim();
    if (data.invoiceDate !== undefined) p.invoiceDate = data.invoiceDate;
    if (data.dueDate !== undefined) p.dueDate = data.dueDate;
    if (data.isDirectDebit !== undefined) p.isDirectDebit = data.isDirectDebit;
    if (data.directDebitDate !== undefined) p.directDebitDate = data.directDebitDate;
    if (data.subtotalWithoutVat !== undefined) p.subtotalWithoutVat = data.subtotalWithoutVat;
    if (data.totalVat !== undefined) p.totalVat = data.totalVat;
    if (data.totalWithVat !== undefined) p.totalWithVat = data.totalWithVat;
    if (data.documentType !== undefined) p.documentType = data.documentType;
    if (data.notes !== undefined) p.notes = data.notes;
    if (data.costCenterGroupId !== undefined) p.costCenterGroupId = data.costCenterGroupId;
    if (data.costCenterCategoryId !== undefined) p.costCenterCategoryId = data.costCenterCategoryId;
    if (data.financialType !== undefined) p.financialType = data.financialType;
    if (data.affectsDre !== undefined) p.affectsDre = data.affectsDre;
    if (data.affectsCashflow !== undefined) p.affectsCashflow = data.affectsCashflow;
    if (data.affectsProfitability !== undefined) p.affectsProfitability = data.affectsProfitability;
    if (data.currency !== undefined) p.currency = data.currency;
    if (data.stockReviewOverride !== undefined) p.stockReviewOverride = data.stockReviewOverride;
    if (data.stockReviewOverrideReason !== undefined) p.stockReviewOverrideReason = data.stockReviewOverrideReason;
    p.subtotalWithoutVat = Invoice.normalizeAmountSign(p.subtotalWithoutVat, p.documentType);
    p.totalVat = Invoice.normalizeAmountSign(p.totalVat, p.documentType);
    p.totalWithVat = Invoice.normalizeAmountSign(p.totalWithVat, p.documentType);
    p.status = "pending";
    p.requiresReview = false;
    p.updatedAt = new Date();
    return new Invoice(p);
  }

  markPaid(paidAt: Date, bankAccountId?: string | null, paymentMethod?: string | null, paymentNotes?: string | null, channel?: PaymentChannel): Invoice {
    if (this.status === "cancelled") {
      throw new Error(`Cannot mark a cancelled invoice as paid: ${this.id}`);
    }
    return new Invoice({
      ...this.toProps(),
      paidAt,
      paymentChannel: channel ?? this.paymentChannel,
      status: "paid",
      reconciliationStatus: "pending_reconciliation",
      paymentBankAccountId: bankAccountId ?? this.paymentBankAccountId,
      paymentMethod: paymentMethod !== undefined ? paymentMethod : this.paymentMethod,
      paymentNotes: paymentNotes !== undefined ? paymentNotes : this.paymentNotes,
      updatedAt: new Date(),
    });
  }

  /**
   * Pagamento PARCIAL registado à mão (fase 1, ADR-0047): soma-se aos anteriores e a fatura continua
   * por pagar — o estado derivado mostra «Paga parcialmente» e o que falta. Quem decide se o valor
   * fecha a fatura é o caso de uso (que conhece o que o banco já cobriu); aqui só se valida o valor.
   */
  recordPartialPayment(paidAt: Date, amountCents: number, channel: PaymentChannel, bankAccountId?: string | null, paymentMethod?: string | null, paymentNotes?: string | null): Invoice {
    if (this.status === "cancelled") throw new Error(`Cannot register a payment on a cancelled invoice: ${this.id}`);
    if (this.status === "paid") throw new Error(`Invoice ${this.id} is already paid`);
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("O valor pago tem de ser positivo.");
    return new Invoice({
      ...this.toProps(),
      paidAt,
      manualPaidCents: (this.manualPaidCents ?? 0) + amountCents,
      paymentChannel: channel,
      paymentBankAccountId: bankAccountId ?? this.paymentBankAccountId,
      paymentMethod: paymentMethod !== undefined ? paymentMethod : this.paymentMethod,
      paymentNotes: paymentNotes !== undefined ? paymentNotes : this.paymentNotes,
      updatedAt: new Date(),
    });
  }

  /**
   * Paga pela conciliação bancária: estado «paga», data do movimento e a marca `BANK_PAYMENT_NOTE` (só os
   * pagamentos com esta marca podem ser desfeitos ao anular a conciliação). Ao contrário de `markPaid`,
   * não mexe no estado de conciliação (quem concilia é que o define).
   */
  markPaidByBank(paidAt: Date, bankAccountId: string | null): Invoice {
    if (this.status === "cancelled") throw new Error(`Cannot mark a cancelled invoice as paid: ${this.id}`);
    return new Invoice({
      ...this.toProps(),
      status: "paid",
      paidAt,
      paymentBankAccountId: bankAccountId ?? this.paymentBankAccountId,
      paymentMethod: "transfer",
      paymentNotes: BANK_PAYMENT_NOTE,
      updatedAt: new Date(),
    });
  }

  /** `true` quando foi a conciliação bancária a deixá-la paga (e por isso a pode desfazer). */
  get isPaidByBank(): boolean {
    return this.status === "paid" && this.paymentNotes === BANK_PAYMENT_NOTE;
  }

  /** Desfaz um pagamento feito pela conciliação: volta a «por pagar» (ou «vencida», se o prazo já passou). */
  reopenBankPayment(today: Date = new Date()): Invoice {
    if (!this.isPaidByBank) throw new Error(`Invoice ${this.id} was not paid by bank reconciliation`);
    const overdue = this.dueDate !== null && this.dueDate.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    return new Invoice({
      ...this.toProps(),
      status: overdue ? "overdue" : "pending",
      paidAt: null,
      paymentMethod: null,
      paymentNotes: null,
      // A conta veio do movimento que deixou de estar associado.
      paymentBankAccountId: null,
      updatedAt: new Date(),
    });
  }

  /** Há movimentos do banco associados (no todo ou em parte) — o pagamento só se desfaz na conciliação. */
  get hasBankCoverage(): boolean {
    return this.isPaidByBank || this.reconciliationStatus === "reconciled" || this.reconciliationStatus === "partially_reconciled";
  }

  /**
   * Desfaz um pagamento registado à mão: volta a «por pagar» (ou «vencida») sem banco. Um pagamento provado
   * pelo extrato nunca se desfaz aqui — anula-se a associação na conciliação (ADR-0047).
   */
  undoManualPayment(today: Date = new Date()): Invoice {
    if (this.status !== "paid") throw new Error(`Invoice ${this.id} is not paid`);
    if (this.hasBankCoverage) throw new Error(`Invoice ${this.id} is paid by the bank`);
    const overdue = this.dueDate !== null && this.dueDate.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    return new Invoice({
      ...this.toProps(),
      status: overdue ? "overdue" : "pending",
      reconciliationStatus: "none",
      paidAt: null,
      paymentMethod: null,
      paymentNotes: null,
      paymentChannel: null,
      paymentBankAccountId: null,
      manualPaidCents: null,
      updatedAt: new Date(),
    });
  }

  markReconciled(): Invoice {
    return new Invoice({
      ...this.toProps(),
      reconciliationStatus: "reconciled",
      updatedAt: new Date(),
    });
  }

  /** Documento de cobrança ligado a um registo existente: passa a obrigação; anexo só se não tinha. */
  linkObligation(obligation: InvoiceObligation, attachmentUrl: string | null): Invoice {
    return new Invoice({ ...this.toProps(), obligation, attachmentUrl: this.attachmentUrl ?? attachmentUrl, updatedAt: new Date() });
  }

  /** F3c: rascunho criado pela importação no Stock — «Enviar para Stock» já decidido pela pessoa. */
  markImportedFromStock(): Invoice {
    return new Invoice({ ...this.toProps(), importOrigin: "stock", stockReviewOverride: "force_create", stockReviewOverrideReason: "Importada no Stock.", updatedAt: new Date() });
  }

  setLineDetailMode(mode: LineDetailMode): Invoice {
    return new Invoice({ ...this.toProps(), lineDetailMode: mode, updatedAt: new Date() });
  }

  markOverdue(): Invoice {
    if (this.status !== "pending") return this;
    return new Invoice({ ...this.toProps(), status: "overdue", updatedAt: new Date() });
  }

  cancel(): Invoice {
    return new Invoice({ ...this.toProps(), status: "cancelled", updatedAt: new Date() });
  }

  setStatus(status: InvoiceStatus): Invoice {
    return new Invoice({ ...this.toProps(), status, updatedAt: new Date() });
  }

  /** Fatura = magnitude positiva. Nota de crédito = sempre negativa — mesmo que o documento original mostre o valor como positivo (regra de negócio, não do chamador). */
  private static normalizeAmountSign(amount: number, documentType: InvoiceDocumentType): number {
    const magnitude = Math.abs(amount);
    return documentType === "credit_note" ? -magnitude : magnitude;
  }

  private toProps(): InvoiceProps {
    return {
      id: this.id,
      supplierId: this.supplierId,
      supplierName: this.supplierName,
      supplierNifSnapshot: this.supplierNifSnapshot,
      invoiceNumber: this.invoiceNumber,
      invoiceDate: this.invoiceDate,
      dueDate: this.dueDate,
      paidAt: this.paidAt,
      isDirectDebit: this.isDirectDebit,
      directDebitDate: this.directDebitDate,
      subtotalWithoutVat: this.subtotalWithoutVat,
      totalVat: this.totalVat,
      totalWithVat: this.totalWithVat,
      documentType: this.documentType,
      status: this.status,
      reconciliationStatus: this.reconciliationStatus,
      lineDetailMode: this.lineDetailMode,
      paymentBankAccountId: this.paymentBankAccountId,
      paymentMethod: this.paymentMethod,
      paymentNotes: this.paymentNotes,
      competenceDate: this.competenceDate,
      notes: this.notes,
      attachmentUrl: this.attachmentUrl,
      source: this.source,
      aiExtractionStatus: this.aiExtractionStatus,
      aiConfidence: this.aiConfidence,
      requiresReview: this.requiresReview,
      costCenterGroupId: this.costCenterGroupId,
      costCenterCategoryId: this.costCenterCategoryId,
      financialType: this.financialType,
      affectsDre: this.affectsDre,
      affectsCashflow: this.affectsCashflow,
      affectsProfitability: this.affectsProfitability,
      currency: this.currency,
      stockReviewOverride: this.stockReviewOverride,
      stockReviewOverrideReason: this.stockReviewOverrideReason,
      obligation: this.obligation,
      importOrigin: this.importOrigin,
      intakeSource: this.intakeSource,
      paymentGroupId: this.paymentGroupId,
      manualPaidCents: this.manualPaidCents,
      paymentChannel: this.paymentChannel,
      readingSource: this.readingSource,
      fiscalQrFields: this.fiscalQrFields,
      entryNumber: this.entryNumber,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      version: this.version,
    };
  }

  withVersion(version: number): Invoice {
    return new Invoice({ ...this.toProps(), version });
  }
}
