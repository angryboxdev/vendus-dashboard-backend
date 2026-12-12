import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Leituras para a conciliação bancária (módulo bank-statements, F6b-4): só este módulo lê `invoices`.
 * Contrato igual ao que o bank-statements usava (o SQL veio de lá, sem alterações).
 */
export interface InvoiceBankMatchDto {
  id: string;
  supplierId: string | null;
  supplierName: string;
  invoiceNumber: string;
  totalWithVat: number; // cents — signed: negative for credit notes (Invoice.normalizeAmountSign)
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  paidAt: string | null; // YYYY-MM-DD
  status: string;
  currency: string;
  documentType: "invoice" | "credit_note";
  /** Documento de pagamento com várias faturas fiscais (ex.: águas + resíduos, emitentes diferentes, um débito). */
  paymentGroupId?: string | null;
  /** Só preenchido por `findByIds` («reconciled», «partially_reconciled», «pending_reconciliation»…). */
  reconciliationStatus?: string;
  /** Canal do pagamento à mão (`company_account` | `off_bank`); null nos dados antigos. Preenchido por `findByIds`/`findCandidates`. */
  paymentChannel?: string | null;
  /** Texto livre do meio de pagamento (dados antigos). Preenchido por `findByIds`/`findCandidates`. */
  paymentMethod?: string | null;
  /** Conta da empresa por onde foi paga à mão (se indicada). Preenchido por `findByIds`/`findAwaitingBankConfirmation`. */
  paymentBankAccountId?: string | null;
}

export interface InvoiceBankMatchReadPort {
  /**
   * Returns invoices with totalWithVat within toleranceCents of amountCents,
   * whose invoiceDate or dueDate falls within the dateFrom–dateTo window,
   * and whose status is pending/unpaid.
   *
   * Only `document_type = 'invoice'` — credit notes are never suggested on
   * this single-candidate path (kept exactly as before; grouped-settlement
   * candidates go through `findBySupplier` instead, see its doc comment).
   */
  findCandidates(
    organizationId: OrganizationId,
    opts: {
      amountCents: number;
      dateFrom: string; // YYYY-MM-DD
      dateTo: string; // YYYY-MM-DD
      toleranceCents?: number;
    }
  ): Promise<InvoiceBankMatchDto[]>;

  /** Returns invoices by their IDs regardless of status or date — used when reconciling. */
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<InvoiceBankMatchDto[]>;

  /**
   * Grouped-settlement candidate pool: ALL non-reconciled documents (both
   * `invoice` AND `credit_note`) for one supplier, in one currency, dated on
   * or before `maxDate` (the movement's booking date — task section 8: a
   * document dated after the movement can only be added via manual
   * selection, never surfaced by the automatic matcher). Not amount-filtered
   * — the caller runs combinatorics over the pool, so amount can't narrow the
   * query. Ordered by invoiceDate desc (nearest-first) and capped generously
   * at the adapter level; the use case re-caps to the matcher's own limit
   * (~40) by exact date-proximity to the movement date.
   */
  /**
   * Faturas de documentos de pagamento com várias faturas fiscais (`payment_group_id` preenchido),
   * não conciliadas, na moeda do movimento, com data (emissão ou vencimento) na janela. O chamador
   * agrupa por documento e procura o que bate com o movimento — os emitentes são diferentes, por
   * isso a procura por fornecedor (`findBySupplier`) nunca os junta.
   */
  findPaymentGroupDocuments(
    organizationId: OrganizationId,
    opts: { currency: string; dateFrom: string; dateTo: string },
  ): Promise<InvoiceBankMatchDto[]>;

  findBySupplier(
    organizationId: OrganizationId,
    opts: {
      supplierId: string;
      currency: string;
      maxDate: string; // YYYY-MM-DD
    }
  ): Promise<InvoiceBankMatchDto[]>;

  /**
   * Faturas marcadas pagas à mão (`status = paid`) que o banco ainda não confirmou por inteiro
   * (`reconciliation_status` ≠ `reconciled`), pagas a partir de `paidFrom` (a data de corte do histórico).
   * O chamador aplica a regra completa (`awaitsBankConfirmation`): canal, notas de crédito, valor em aberto.
   */
  findAwaitingBankConfirmation(organizationId: OrganizationId, paidFrom: string): Promise<InvoiceBankMatchDto[]>;

  /**
   * Todas as faturas válidas (sem anuladas nem rascunhos da IA), com o estado e o total — para a reparação do
   * estado de conciliação pelas ligações reais (F5).
   */
  listForReconciliationRepair(organizationId: OrganizationId): Promise<InvoiceRepairRowDto[]>;
}

export interface InvoiceRepairRowDto {
  id: string;
  status: string;
  reconciliationStatus: string;
  /** Cêntimos, com sinal (notas de crédito negativas). */
  totalWithVatCents: number;
}
