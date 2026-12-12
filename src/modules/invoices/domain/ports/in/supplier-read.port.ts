import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Totais das faturas de um fornecedor (euros). Fornecedor sem faturas → tudo a zero. */
export interface SupplierInvoiceSummaryDto {
  supplierId: string;
  invoiceCount: number;
  totalBilled: number;
  totalPaid: number;
  totalPending: number;
  lastInvoiceDate: Date | null;
  lastPaymentDate: Date | null;
}

/** Fatura na ficha do fornecedor (euros). */
export interface SupplierInvoiceListRowDto {
  id: string;
  invoiceNumber: string;
  invoiceDate: Date;
  dueDate: Date | null;
  totalWithoutVat: number;
  vatAmount: number;
  totalWithVat: number;
  /** "invoice" | "credit_note" */
  documentType: string;
  status: string;
  paidAt: Date | null;
  attachmentUrl: string | null;
}

/** Linha de uma fatura confirmada do fornecedor (só faturas; euros). O nome do artigo de stock não vem daqui. */
export interface SupplierPurchasedLineDto {
  invoiceDate: Date;
  description: string;
  supplierItemCode: string | null;
  stockItemId: string | null;
  unitCostWithoutVat: number;
  totalWithVat: number;
}

/** Faturas lançadas desde uma data e as suas linhas (cêntimos, datas YYYY-MM-DD). */
export interface SupplierPlanningInvoicesDto {
  invoices: { id: string; date: string; netCents: number }[];
  lines: { categoryId: string | null; netCents: number }[];
}

/**
 * Faturas de um fornecedor para o módulo financial-base (F6b-8): só este módulo lê `invoices`/`invoice_lines`.
 * Contrato igual ao que a financial-base usava (o SQL veio de lá, sem alterações).
 */
export interface SupplierInvoicesReadPort {
  summariesForSuppliers(organizationId: OrganizationId, supplierIds: string[]): Promise<SupplierInvoiceSummaryDto[]>;
  /** Sem rascunhos em processamento; por data de emissão descendente; filtro opcional por `invoice_date`. */
  listBySupplier(organizationId: OrganizationId, supplierId: string, filter?: { startDate?: Date; endDate?: Date }): Promise<SupplierInvoiceListRowDto[]>;
  /** Linhas das faturas confirmadas (sem anuladas, rascunhos, em revisão nem notas de crédito). */
  purchasedLines(organizationId: OrganizationId, supplierId: string): Promise<SupplierPurchasedLineDto[]>;
  /** Faturas lançadas desde `since` (sem rascunhos nem anuladas) e as suas linhas. Sem faturas → sem linhas. */
  planningInvoices(organizationId: OrganizationId, supplierId: string, since: string): Promise<SupplierPlanningInvoicesDto>;
}
