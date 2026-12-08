import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceReconciliationWritePort } from "../../domain/ports/out/invoice-reconciliation-write.port.js";

/**
 * Cross-module adapter: writes to the `invoices` table without importing
 * any code from the invoices module (mirrors SupabaseInvoiceMatchReadAdapter).
 */
export class SupabaseInvoiceReconciliationWriteAdapter implements InvoiceReconciliationWritePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  /**
   * Só o estado de conciliação. O pagamento (estado «paga», data, marca do banco) é feito pelo módulo
   * invoices através de `InvoicePaymentCascadeWrite` → `SettleInvoiceFromBank` (ADR-0047: um só caminho
   * muda o estado de pagamento; esta tabela nunca é escrita para isso a partir daqui).
   */
  async markReconciled(organizationId: OrganizationId, invoiceId: string, _movementDate: Date): Promise<void> {
    const { error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .update({ reconciliation_status: "reconciled" })
      .eq("id", invoiceId);

    if (error) throw new Error(error.message);
  }

  async markPartiallyReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .update({ reconciliation_status: "partially_reconciled" })
      .eq("id", invoiceId);

    if (error) throw new Error(error.message);
  }

  async markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .update({ reconciliation_status: "pending_reconciliation" })
      .eq("id", invoiceId);

    if (error) throw new Error(error.message);
  }
}
