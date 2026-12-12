import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Output port para sincronização de ocorrências recorrentes a partir do módulo invoices.
 * Implementado por `PayableRecurrencesOccurrenceSyncAdapter`, que delega na porta de entrada do módulo
 * payable-recurrences (F6: antes escrevia diretamente na tabela das ocorrências).
 */
export interface OccurrenceSyncPort {
  /** Marca como paga a ocorrência vinculada a esta fatura, se existir e não estiver já paga/reconciliada/cancelada. */
  markPaidByInvoiceId(organizationId: OrganizationId, invoiceId: string, paidAt: Date): Promise<void>;
  /** Desfaz: a ocorrência paga ligada a esta fatura volta a «invoice_linked» (conciliação anulada). */
  reopenByInvoiceId(organizationId: OrganizationId, invoiceId: string): Promise<void>;
}
