import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Output port de leitura/escrita de faturas para o módulo payable-entries.
 * Declarado aqui para manter independência — servido pelas portas de entrada
 * do módulo invoices (`PayableInvoiceReadPort` + `MarkInvoicePaidPort`, F6b-7);
 * este módulo nunca lê nem escreve a tabela `invoices`.
 */
export interface InvoiceSnapshot {
  id: string;
  supplierId: string | null;
  supplierName: string;
  invoiceNumber: string;
  dueDate: string | null; // YYYY-MM-DD
  totalWithVat: number;   // cents
  status: string;
}

export interface InvoiceReadPort {
  findById(organizationId: OrganizationId, id: string): Promise<InvoiceSnapshot | null>;
  /** Marca a fatura como paga quando o payable ligado é pago. */
  markPaid(organizationId: OrganizationId, invoiceId: string, paidAt: Date): Promise<void>;
}
