import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { InvoiceReconciliationWritePort } from "../../domain/ports/out/invoice-reconciliation-write.port.js";
import type { SetInvoiceReconciliationStatusPort } from "../../../invoices/domain/ports/in/bank-payment.ports.js";

/**
 * Estado de conciliação da fatura pela porta de entrada do módulo invoices (F6b: o dono da tabela escreve).
 * Só o `reconciliation_status`; o pagamento segue por `InvoicePaymentCascadeWrite` → `SettleInvoiceFromBank`.
 */
export class InvoicesReconciliationWriteAdapter implements InvoiceReconciliationWritePort {
  constructor(private readonly status: SetInvoiceReconciliationStatusPort) {}

  markReconciled(organizationId: OrganizationId, invoiceId: string, _movementDate: Date): Promise<void> {
    return this.status.markReconciled(organizationId, invoiceId);
  }

  markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.status.markPartiallyReconciled(organizationId, invoiceId);
  }

  markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.status.markUnreconciled(organizationId, invoiceId);
  }
}
