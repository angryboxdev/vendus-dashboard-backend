import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Fatura vista pelas contas a pagar (pagar a conta a pagar paga a fatura ligada). */
export interface PayableInvoiceDto {
  id: string;
  supplierId: string | null;
  supplierName: string;
  invoiceNumber: string;
  dueDate: string | null; // YYYY-MM-DD
  totalWithVat: number; // cents
  status: string;
}

/**
 * Leitura das faturas para o módulo payable-entries (F6b-7): só este módulo lê `invoices`.
 * Contrato igual ao que as contas a pagar usavam (o SQL veio de lá, sem alterações).
 */
export interface PayableInvoiceReadPort {
  findById(organizationId: OrganizationId, id: string): Promise<PayableInvoiceDto | null>;
}
