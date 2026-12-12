import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Pagamento de faturas pela conciliação bancária (para o módulo bank-statements, ligado em server.ts):
 * a fatura conciliada por inteiro fica paga e a conta a pagar e a ocorrência ligadas acompanham, como em
 * «marcar como paga»; ao anular a conciliação, o que a conciliação pagou volta a «por pagar».
 */
export interface SettleInvoiceFromBankCommand {
  organizationId: OrganizationId;
  invoiceId: string;
  /** Data do movimento (YYYY-MM-DD). */
  paidAt: string;
  bankAccountId: string | null;
  /** A fatura não estava paga antes desta conciliação (só então leva a marca «paga pela conciliação»). */
  paidByThisReconciliation: boolean;
}

export interface SettleInvoiceFromBankPort {
  execute(command: SettleInvoiceFromBankCommand): Promise<void>;
}

export interface ReopenInvoiceFromBankCommand {
  organizationId: OrganizationId;
  invoiceId: string;
}

export interface ReopenInvoiceFromBankPort {
  /** Só desfaz se foi a conciliação a pagá-la (nunca um pagamento marcado à mão). `true` se reabriu. */
  execute(command: ReopenInvoiceFromBankCommand): Promise<boolean>;
}

/** Estado de conciliação da fatura (`reconciliation_status`), mantido pela conciliação bancária. */
export type InvoiceReconciliationStatusValue = "none" | "pending_reconciliation" | "partially_reconciled" | "reconciled";

/**
 * Estado de conciliação da fatura, escrito só pelo módulo invoices (F6b): o bank-statements diz o que as
 * ligações cobrem e esta porta grava. Nunca muda o estado de pagamento (isso é `SettleInvoiceFromBank`).
 */
export interface SetInvoiceReconciliationStatusPort {
  /** Ligações cobrem o total. */
  markReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  /** Há ligações, mas não cobrem o total. */
  markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  /** Sem ligações: paga → `pending_reconciliation` (a confirmar no banco); por pagar → `none`. */
  markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  /** Compare-and-set (reparação, F5): só grava se o estado atual for `from`. `true` se gravou. */
  setIfCurrent(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatusValue): Promise<boolean>;
}
