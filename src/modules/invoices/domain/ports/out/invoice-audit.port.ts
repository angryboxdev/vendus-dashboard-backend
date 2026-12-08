import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Registo de auditoria de uma fatura (F1 §1.4): quem, de onde, antes/depois e motivo. Só se acrescenta. */
export interface InvoiceAuditEntry {
  invoiceId: string;
  action: "create" | "confirm" | "update" | "delete" | "payment";
  actor: string;
  origin: "manual" | "import" | "system";
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Registo já gravado, com a data. */
export interface InvoiceAuditRecord extends InvoiceAuditEntry {
  /** ISO 8601 */
  at: string;
}

export interface InvoiceAuditPort {
  record(organizationId: OrganizationId, entry: InvoiceAuditEntry): Promise<void>;
  /** Registos de uma fatura, do mais antigo para o mais recente (histórico, fase 2). */
  listForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceAuditRecord[]>;
}
