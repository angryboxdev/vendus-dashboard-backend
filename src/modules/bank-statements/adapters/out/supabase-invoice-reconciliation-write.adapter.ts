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

  /**
   * Sem nenhum movimento associado: paga à mão → continua «a confirmar no banco» (`pending_reconciliation`);
   * por pagar → sem banco (`none`). Antes ficava sempre `pending_reconciliation`, e a DRE deixava de contar
   * a fatura reaberta como «por pagar». Chamar depois de o pagamento feito pelo banco ter sido desfeito.
   */
  async markUnreconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    const [paid, unpaid] = await Promise.all([
      this.scopedQuery(organizationId)
        .table("invoices")
        .update({ reconciliation_status: "pending_reconciliation" })
        .eq("id", invoiceId)
        .eq("status", "paid"),
      this.scopedQuery(organizationId)
        .table("invoices")
        .update({ reconciliation_status: "none" })
        .eq("id", invoiceId)
        .neq("status", "paid"),
    ]);

    if (paid.error) throw new Error(paid.error.message);
    if (unpaid.error) throw new Error(unpaid.error.message);
  }
}
