import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Movimento do extrato associado (conciliado) a uma fatura — para o histórico (fase 2, B5). Só leitura. */
export interface InvoiceBankLink {
  movementId: string;
  /** ISO 8601: quando foi associado. */
  linkedAt: string;
  /** YYYY-MM-DD */
  bookingDate: string;
  description: string;
  amountCents: number;
}

export interface InvoiceBankLinksReadPort {
  listForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLink[]>;
}
