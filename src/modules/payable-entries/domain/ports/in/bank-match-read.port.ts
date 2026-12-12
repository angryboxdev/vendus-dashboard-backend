import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Leituras para a conciliação bancária (módulo bank-statements, F6b-4): só este módulo lê `payable_entries`.
 * Contrato igual ao que o bank-statements usava (o SQL veio de lá, sem alterações).
 */
export interface PayableBankMatchDto {
  id: string;
  supplierId: string | null;
  supplierName: string;
  description: string;
  amount: number; // cents
  dueDate: string; // YYYY-MM-DD
  status: string;
  invoiceId: string | null;
}

export interface PayableBankMatchReadPort {
  /**
   * Returns payable entries with amount within toleranceCents of amountCents,
   * whose dueDate falls between dateFrom and dateTo, and whose status is pending/overdue.
   */
  findCandidates(
    organizationId: OrganizationId,
    opts: {
      amountCents: number;
      dateFrom: string; // YYYY-MM-DD
      dateTo: string; // YYYY-MM-DD
      toleranceCents?: number;
    }
  ): Promise<PayableBankMatchDto[]>;

  /** Returns payable entries by their IDs regardless of status or date — used when reconciling. */
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<PayableBankMatchDto[]>;

  /** Todas as contas a pagar com fatura (id → fatura), para a reparação do estado de conciliação (F5). */
  listInvoiceLinks(organizationId: OrganizationId): Promise<{ id: string; invoiceId: string }[]>;
}
