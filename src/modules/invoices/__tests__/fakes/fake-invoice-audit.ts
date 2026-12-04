import type { InvoiceAuditEntry, InvoiceAuditPort, InvoiceAuditRecord } from "../../domain/ports/out/invoice-audit.port.js";

export class FakeInvoiceAudit implements InvoiceAuditPort {
  entries: InvoiceAuditEntry[] = [];
  /** Data de cada registo (por ordem), para o histórico. */
  private stamps: string[] = [];
  private clock = Date.parse("2026-12-01T09:00:00.000Z");
  async record(_o: unknown, entry: InvoiceAuditEntry): Promise<void> {
    this.entries.push(entry);
    this.clock += 60_000;
    this.stamps.push(new Date(this.clock).toISOString());
  }
  async listForInvoice(_o: unknown, invoiceId: string): Promise<InvoiceAuditRecord[]> {
    return this.entries.map((e, k) => ({ ...e, at: this.stamps[k]! })).filter((e) => e.invoiceId === invoiceId);
  }
}
