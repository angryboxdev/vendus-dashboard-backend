import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceReconciliationStatusValue } from "../../domain/ports/in/bank-payment.ports.js";
import type { InvoiceReconciliationStatusStorePort } from "../../domain/ports/out/invoice-reconciliation-status-store.port.js";

/**
 * Só o `reconciliation_status`. O pagamento (estado «paga», data, marca do banco) é feito por
 * `SettleInvoiceFromBank` (ADR-0047: um só caminho muda o estado de pagamento).
 */
export class SupabaseInvoiceReconciliationStatusAdapter implements InvoiceReconciliationStatusStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async markReconciled(organizationId: OrganizationId, invoiceId: string): Promise<void> {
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
   * por pagar → sem banco (`none`). Chamar depois de o pagamento feito pelo banco ter sido desfeito.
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

  async setIfCurrent(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatusValue): Promise<boolean> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .update({ reconciliation_status: to })
      .eq("id", invoiceId)
      .eq("reconciliation_status", from)
      .select("id");
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  }
}
