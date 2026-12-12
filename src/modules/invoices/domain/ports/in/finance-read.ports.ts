import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Peso de uma parte da fatura numa categoria (normalmente o líquido dessa parte). */
export interface InvoiceCategoryWeightDto {
  groupId: string | null;
  categoryId: string | null;
  weight: number;
  /** Parte sem IVA (ex.: 100/123); null = IVA desconhecido. Só nas linhas. */
  netRatio?: number | null;
}

/** Categoria de uma fatura para a DRE: cabeçalho, repartições («Por valores») ou linhas («Por artigo»). */
export interface InvoiceCategoryDataDto {
  mode: "simple" | "detailed" | "by_values";
  groupId: string | null;
  categoryId: string | null;
  netRatio: number | null;
  allocations: InvoiceCategoryWeightDto[];
  lines: InvoiceCategoryWeightDto[];
  /** Competência (a de competência, senão a da fatura). */
  date: string | null;
  /** Fornecedor · número. */
  label: string | null;
}

/**
 * Leituras das faturas para o Fluxo de caixa e a DRE (módulo cash-flow, F6b-3): só este módulo lê as
 * tabelas `invoices`, `invoice_allocations` e `invoice_lines`.
 */
export interface InvoiceFinanceReadPort {
  /** Categoria de cada fatura pedida (as que não existem ficam de fora). */
  categoryData(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, InvoiceCategoryDataDto>>;
  /** Por pagar (pending/overdue, total > 0) com competência no intervalo; o total em cêntimos. */
  unpaidInPeriod(organizationId: OrganizationId, from: string, to: string): Promise<{ id: string; totalCents: number }[]>;
  /** Rácio sem IVA ÷ com IVA das últimas `sample` faturas de cada categoria até `until`. */
  recentNetRatios(organizationId: OrganizationId, until: string, sample: number): Promise<Map<string, number>>;
}
