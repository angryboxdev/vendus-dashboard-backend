import { OccurrenceInvalidTransitionError } from "../errors.js";

// ── Value types ────────────────────────────────────────────────────────────────

export type OccurrenceStatus =
  | "forecast"          // previsão gerada, sem documento real
  | "awaiting_invoice"  // documento obrigatório antes de pagar
  | "invoice_linked"    // fatura associada e validada
  | "paid"              // pagamento registado
  | "cancelled";        // anulada

export type OccurrencePaymentMethod =
  | "transfer"
  | "direct_debit"
  | "check"
  | "cash"
  | "card"
  | "mbway"
  | "other";

/** YYYY-MM (e.g. "2026-09") */
export type OccurrencePeriod = string;

const TERMINAL_STATUSES: OccurrenceStatus[] = ["paid", "cancelled"];

// ── Internal props ─────────────────────────────────────────────────────────────

interface OccurrenceProps {
  id: string;
  recurrenceId: string;
  /** YYYY-MM — identifies the month this occurrence belongs to */
  period: OccurrencePeriod;
  estimatedAmountCents: number;
  /** Real amount in cents — set when invoice is linked */
  realAmountCents: number | null;
  dueDate: Date;
  status: OccurrenceStatus;
  /** Whether this recurrence requires an invoice before payment */
  requireInvoice: boolean;
  invoiceId: string | null;
  paidAt: Date | null;
  paymentMethod: OccurrencePaymentMethod | null;
  paymentBankAccountId: string | null;
  paymentNotes: string | null;
  notes: string | null;
  /** URL of a document (invoice PDF, payment proof, salary sheet) stored in Supabase Storage. */
  documentUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ── Entity ─────────────────────────────────────────────────────────────────────

export class RecurrenceOccurrence {
  readonly id: string;
  readonly recurrenceId: string;
  readonly period: OccurrencePeriod;
  readonly estimatedAmountCents: number;
  readonly realAmountCents: number | null;
  readonly dueDate: Date;
  readonly status: OccurrenceStatus;
  readonly requireInvoice: boolean;
  readonly invoiceId: string | null;
  readonly paidAt: Date | null;
  readonly paymentMethod: OccurrencePaymentMethod | null;
  readonly paymentBankAccountId: string | null;
  readonly paymentNotes: string | null;
  readonly notes: string | null;
  readonly documentUrl: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  private constructor(props: OccurrenceProps) {
    this.id = props.id;
    this.recurrenceId = props.recurrenceId;
    this.period = props.period;
    this.estimatedAmountCents = props.estimatedAmountCents;
    this.realAmountCents = props.realAmountCents;
    this.dueDate = props.dueDate;
    this.status = props.status;
    this.requireInvoice = props.requireInvoice;
    this.invoiceId = props.invoiceId;
    this.paidAt = props.paidAt;
    this.paymentMethod = props.paymentMethod;
    this.paymentBankAccountId = props.paymentBankAccountId;
    this.paymentNotes = props.paymentNotes;
    this.notes = props.notes;
    this.documentUrl = props.documentUrl;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
  }

  // ── Factories ────────────────────────────────────────────────────────────────

  static create(props: {
    recurrenceId: string;
    period: OccurrencePeriod;
    estimatedAmountCents: number;
    dueDate: Date;
    requireInvoice: boolean;
    notes?: string | null;
  }): RecurrenceOccurrence {
    const initialStatus: OccurrenceStatus = props.requireInvoice ? "awaiting_invoice" : "forecast";
    const now = new Date();
    return new RecurrenceOccurrence({
      id: crypto.randomUUID(),
      recurrenceId: props.recurrenceId,
      period: props.period,
      estimatedAmountCents: props.estimatedAmountCents,
      realAmountCents: null,
      dueDate: props.dueDate,
      status: initialStatus,
      requireInvoice: props.requireInvoice,
      invoiceId: null,
      paidAt: null,
      paymentMethod: null,
      paymentBankAccountId: null,
      paymentNotes: null,
      notes: props.notes ?? null,
      documentUrl: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: OccurrenceProps): RecurrenceOccurrence {
    return new RecurrenceOccurrence(props);
  }

  // ── Transitions ──────────────────────────────────────────────────────────────

  /**
   * Links an invoice/document to this occurrence.
   * Valid from: forecast, awaiting_invoice
   * Result: invoice_linked
   */
  /**
   * Novo valor previsto (ex.: prestação de empréstimo, que muda de mês para mês). Só enquanto a ocorrência
   * está em previsão; com fatura, paga ou cancelada fica como está.
   */
  reestimate(estimatedAmountCents: number): RecurrenceOccurrence {
    if (this.status !== "forecast" || estimatedAmountCents === this.estimatedAmountCents) return this;
    if (!Number.isInteger(estimatedAmountCents) || estimatedAmountCents < 0) throw new Error("estimatedAmountCents must be a non-negative integer");
    return new RecurrenceOccurrence({ ...this.toProps(), estimatedAmountCents, updatedAt: new Date() });
  }

  /** Paga sem a fatura que o contrato exige (ex.: débito direto antes de a fatura chegar) — aviso «falta a fatura». */
  get missingInvoice(): boolean {
    return this.status === "paid" && this.requireInvoice && this.invoiceId === null;
  }

  linkInvoice(invoiceId: string, realAmountCents: number): RecurrenceOccurrence {
    if (realAmountCents <= 0) throw new Error("realAmountCents must be greater than zero");
    // A fatura chega depois do pagamento: a ocorrência continua paga e passa a ter a fatura (o real é o dela).
    if (this.status === "paid" && this.invoiceId === null) {
      return new RecurrenceOccurrence({ ...this.toProps(), invoiceId, realAmountCents, updatedAt: new Date() });
    }
    if (this.status !== "forecast" && this.status !== "awaiting_invoice") {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "invoice_linked");
    }
    return new RecurrenceOccurrence({
      ...this.toProps(),
      invoiceId,
      realAmountCents,
      status: "invoice_linked",
      updatedAt: new Date(),
    });
  }

  /**
   * Marks occurrence as paid directly (no payable entry required).
   * Valid from: forecast, awaiting_invoice, invoice_linked. Exigir fatura não impede o pagamento
   * (ADR-0047, adenda): paga sem fatura fica com o aviso «falta a fatura» (`missingInvoice`).
   * Result: paid
   */
  markPaid(
    paidAt: Date,
    paymentMethod?: OccurrencePaymentMethod | null,
    paymentBankAccountId?: string | null,
    paymentNotes?: string | null,
    /** Pago pelo banco sem fatura: o valor pago passa a ser o real (Gabriel: 1 400 € pagos, 1 350 € previstos). */
    paidAmountCents?: number,
  ): RecurrenceOccurrence {
    const validFrom: OccurrenceStatus[] = ["forecast", "awaiting_invoice", "invoice_linked"];
    if (!validFrom.includes(this.status)) {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "paid");
    }
    return new RecurrenceOccurrence({
      ...this.toProps(),
      status: "paid",
      paidAt,
      paymentMethod: paymentMethod ?? null,
      paymentBankAccountId: paymentBankAccountId ?? null,
      paymentNotes: paymentNotes ?? null,
      ...(paidAmountCents !== undefined && this.invoiceId === null && { realAmountCents: paidAmountCents > 0 ? paidAmountCents : null }),
      updatedAt: new Date(),
    });
  }

  /**
   * Paga pelo banco, sem fatura, com mais do que um movimento (Lucas: dois pagamentos em dezembro): o real
   * passa a ser a soma dos movimentos; `paymentNotes` aponta para um movimento que continua ligado.
   * Com fatura o real é sempre o da fatura — nada muda.
   */
  setBankPaidAmount(totalPaidCents: number, paymentNotes?: string): RecurrenceOccurrence {
    if (this.status !== "paid") throw new OccurrenceInvalidTransitionError(this.id, this.status, "set-bank-paid-amount");
    if (this.invoiceId !== null) return this;
    return new RecurrenceOccurrence({
      ...this.toProps(),
      realAmountCents: totalPaidCents > 0 ? totalPaidCents : null,
      ...(paymentNotes !== undefined && { paymentNotes }),
      updatedAt: new Date(),
    });
  }

  /**
   * O contrato mudou «exige fatura»: as ocorrências ainda em aberto e sem fatura seguem o contrato (a renda
   * deixou de exigir fatura, mas as ocorrências criadas antes continuavam «à espera de fatura»).
   */
  syncRequireInvoice(requireInvoice: boolean): RecurrenceOccurrence {
    if (requireInvoice === this.requireInvoice || this.invoiceId !== null) return this;
    if (this.status !== "forecast" && this.status !== "awaiting_invoice") return this;
    return new RecurrenceOccurrence({
      ...this.toProps(),
      requireInvoice,
      status: requireInvoice ? "awaiting_invoice" : "forecast",
      updatedAt: new Date(),
    });
  }

  /**
   * Desfaz um pagamento (o movimento bancário que o pagou foi desconciliado): volta ao estado anterior
   * ao pagamento — fatura ligada, à espera de fatura ou previsão — e limpa os dados do pagamento.
   */
  reopenPayment(): RecurrenceOccurrence {
    if (this.status !== "paid") throw new OccurrenceInvalidTransitionError(this.id, this.status, "reopen-payment");
    return new RecurrenceOccurrence({
      ...this.toProps(),
      status: this.invoiceId ? "invoice_linked" : this.requireInvoice ? "awaiting_invoice" : "forecast",
      // Sem fatura, o real só vinha do pagamento: volta ao previsto.
      realAmountCents: this.invoiceId ? this.realAmountCents : null,
      paidAt: null,
      paymentMethod: null,
      paymentBankAccountId: null,
      paymentNotes: null,
      updatedAt: new Date(),
    });
  }

  /**
   * Cancels this occurrence. Terminal states cannot be cancelled.
   * Result: cancelled
   */
  /**
   * Desfaz a associação a uma fatura (correção de uma associação errada, automática ou manual):
   * volta ao estado inicial e o valor real desaparece. Só antes de paga.
   */
  unlinkInvoice(): RecurrenceOccurrence {
    if (this.status !== "invoice_linked" || !this.invoiceId) {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "unlink-invoice");
    }
    return new RecurrenceOccurrence({
      ...this.toProps(),
      invoiceId: null,
      realAmountCents: null,
      status: this.requireInvoice ? "awaiting_invoice" : "forecast",
      updatedAt: new Date(),
    });
  }

  /**
   * Documento de pagamento com várias faturas: a fatura de ligação foi apagada (passa a outra do
   * documento) ou o documento mudou — o real passa a ser a soma das faturas que restam. Só antes de paga.
   */
  reanchorInvoice(invoiceId: string, realAmountCents: number): RecurrenceOccurrence {
    if (this.status !== "invoice_linked") {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "reanchor-invoice");
    }
    if (realAmountCents <= 0) throw new Error("realAmountCents must be greater than zero");
    return new RecurrenceOccurrence({ ...this.toProps(), invoiceId, realAmountCents, updatedAt: new Date() });
  }

  /** Aceita uma fatura: ainda sem fatura e antes de paga/cancelada. */
  isOpenForInvoice(): boolean {
    return this.invoiceId === null && (this.status === "forecast" || this.status === "awaiting_invoice");
  }

  cancel(): RecurrenceOccurrence {
    if (this.status === "cancelled" || this.status === "paid") {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "cancelled");
    }
    return new RecurrenceOccurrence({ ...this.toProps(), status: "cancelled", updatedAt: new Date() });
  }

  setDocumentUrl(url: string | null): RecurrenceOccurrence {
    if (this.isTerminal()) {
      throw new OccurrenceInvalidTransitionError(this.id, this.status, "set-document");
    }
    return new RecurrenceOccurrence({ ...this.toProps(), documentUrl: url, updatedAt: new Date() });
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  isTerminal(): boolean {
    return TERMINAL_STATUSES.includes(this.status);
  }

  /** The effective amount: real when available, estimated otherwise. Always in cents. */
  get effectiveAmountCents(): number {
    return this.realAmountCents ?? this.estimatedAmountCents;
  }

  private toProps(): OccurrenceProps {
    return {
      id: this.id,
      recurrenceId: this.recurrenceId,
      period: this.period,
      estimatedAmountCents: this.estimatedAmountCents,
      realAmountCents: this.realAmountCents,
      dueDate: this.dueDate,
      status: this.status,
      requireInvoice: this.requireInvoice,
      invoiceId: this.invoiceId,
      paidAt: this.paidAt,
      paymentMethod: this.paymentMethod,
      paymentBankAccountId: this.paymentBankAccountId,
      paymentNotes: this.paymentNotes,
      notes: this.notes,
      documentUrl: this.documentUrl,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

// ── Display state (computed, not persisted) ─────────────────────────────────────
//
// Spec Task_Recorrencias_Conciliacao_AngryBox.md §7 lists 7 estados: Previsto,
// Aguardando fatura, Fatura vinculada, Aguardando pagamento, Pago, Pago
// parcialmente, Vencido. "Fatura vinculada" and "Previsto" collapse into
// "awaiting_payment" here: once an occurrence has no invoice gate left (either
// it never required one, or the invoice is already linked), there is no real
// behavioural difference in this system between "still just a forecast" and
// "ready to be paid" — both are equally reconcilable at any time. Splitting
// them would need an arbitrary days-before-due-date threshold with no
// business rule backing it yet.

export type OccurrenceDisplayState =
  | "awaiting_invoice"
  | "awaiting_payment"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled";

/** Same tolerance used for bank reconciliation partial-match detection (bank-statements' PARTIAL_TOLERANCE_CENTS). */
export const DISPLAY_STATE_TOLERANCE_CENTS = 100;

/**
 * Computed live from `paidAmountCents` (sum of whatever bank movements/invoice
 * allocations back this occurrence — resolved by the caller, since that
 * depends on cross-module reads the entity itself has no access to) and
 * today's date. Never stored: an unreconciliation, a newly-linked bank
 * movement, or the day simply passing all change the result on next read
 * without needing any write-back to this entity.
 */
export function computeOccurrenceDisplayState(
  occurrence: RecurrenceOccurrence,
  paidAmountCents: number,
  today: Date = new Date(),
): OccurrenceDisplayState {
  if (occurrence.status === "cancelled") return "cancelled";
  if (occurrence.status === "awaiting_invoice") return "awaiting_invoice";

  const remaining = occurrence.effectiveAmountCents - paidAmountCents;
  if (occurrence.status === "paid" || remaining <= DISPLAY_STATE_TOLERANCE_CENTS) return "paid";
  if (paidAmountCents > 0) return "partially_paid";

  const due = occurrence.dueDate;
  const dueDateOnly = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return dueDateOnly < todayOnly ? "overdue" : "awaiting_payment";
}

/**
 * Desvio da fatura face ao previsto a partir do qual a ocorrência fica com aviso
 * («associa e avisa» — pedido do utilizador, 2026-10-26). A associação acontece na mesma.
 */
export const INVOICE_DEVIATION_WARNING_PERCENT = 20;

/** (real − previsto) / previsto × 100, com 1 casa; null sem valor real. */
export function invoiceDeviationPercent(o: Pick<RecurrenceOccurrence, "realAmountCents" | "estimatedAmountCents">): number | null {
  if (o.realAmountCents === null || o.estimatedAmountCents <= 0) return null;
  return Math.round(((o.realAmountCents - o.estimatedAmountCents) / o.estimatedAmountCents) * 1000) / 10;
}
