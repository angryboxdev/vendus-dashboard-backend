import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface InvoiceReconciliationWritePort {
  /**
   * Marca a fatura como totalmente conciliada. Na composição real, o decorador
   * `InvoicePaymentCascadeWrite` paga-a pelo módulo invoices (data do movimento).
   */
  markReconciled(organizationId: OrganizationId, invoiceId: string, movementDate: Date, bankAccountId?: string | null): Promise<void>;

  /**
   * Marca a fatura como parcialmente conciliada (tem links mas não cobre o total).
   */
  markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void>;

  /**
   * Reverte para pending_reconciliation (links removidos ou total alocado = 0).
   * Não reverte o status de pagamento — uma fatura paga mantém-se paga.
   */
  markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void>;
}
