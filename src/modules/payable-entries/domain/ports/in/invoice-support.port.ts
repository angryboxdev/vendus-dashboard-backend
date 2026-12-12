import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Conta a pagar ativa para o razão das Faturas. */
export interface LedgerPayableDto {
  id: string;
  invoiceId: string | null;
  status: string;
  amountCents: number;
  dueDate: string | null;
  supplierId: string | null;
  supplierName: string;
  description: string;
}

/** Conta a pagar candidata a «mesma obrigação» (ler documento de pagamento). */
export interface PayableObligationDto {
  id: string;
  invoiceId: string | null;
  description: string;
  supplierName: string;
  amountCents: number;
  dueDate: string | null;
  status: string;
}

/**
 * Leituras das contas a pagar para o módulo invoices (F6b-6): só este módulo lê `payable_entries` por ele.
 * Contrato igual ao que as Faturas usavam (o SQL veio de lá, sem alterações).
 */
export interface PayableInvoiceSupportPort {
  /** Todas as não canceladas (paginado). */
  listActivePayables(organizationId: OrganizationId): Promise<LedgerPayableDto[]>;
  /** Com o mesmo valor ou cuja descrição contém um dos prefixos (até 200). Sem critérios → nenhuma. */
  findObligationCandidates(organizationId: OrganizationId, query: { amountCents: number | null; numberPrefixes: string[] }): Promise<PayableObligationDto[]>;
}
