import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Fatura vista pelas Recorrências (associar a uma ocorrência, documento de pagamento). */
export interface RecurrenceInvoiceDto {
  id: string;
  supplierId: string | null;
  supplierName: string;
  invoiceDate: string;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  documentType: string;
  totalWithVatCents: number;
  dueDate: string | null; // YYYY-MM-DD
  status: string;
  paidAt: string | null; // ISO timestamp
  paymentGroupId: string | null;
}

/**
 * Leituras das faturas para o módulo payable-recurrences (F6b-5): só este módulo lê `invoices`.
 * Contrato igual ao que as Recorrências usavam (o SQL veio de lá, sem alterações).
 */
export interface RecurrenceInvoiceReadPort {
  findById(organizationId: OrganizationId, id: string): Promise<RecurrenceInvoiceDto | null>;
  /** Para cada fatura, as faturas do mesmo documento de pagamento (ou só ela). */
  findPaymentGroupMembers(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, RecurrenceInvoiceDto[]>>;
  findByPaymentGroup(organizationId: OrganizationId, paymentGroupId: string): Promise<RecurrenceInvoiceDto[]>;
}
