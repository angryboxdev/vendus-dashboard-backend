import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * «Linhas por ler» (2026-12-06): fatura que entrou só pelo QR, mas cujas linhas fazem falta
 * (`supplierNeedsLines`). A fila lê-as depois, em segundo plano — a fatura já está em «Por rever».
 * Guardado na fatura (sobrevive a reinícios e serve também as faturas por email).
 */
export interface InvoiceLinesPendingPort {
  mark(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  clear(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  /** Rascunhos com linhas por ler, os mais antigos primeiro. */
  listPending(organizationId: OrganizationId, limit: number): Promise<string[]>;
}
