import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceBankLink, InvoiceBankLinksReadPort } from "../../domain/ports/out/invoice-bank-links-read.port.js";

/**
 * Lê `bank_movement_entity_links` + `bank_movements` diretamente (só leitura), sem importar o módulo
 * bank-statements — o mesmo padrão do razão de contas a pagar (D10).
 */
export class SupabaseInvoiceBankLinksReadAdapter implements InvoiceBankLinksReadPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async listForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLink[]> {
    const { data: links, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select("movement_id, allocated_amount_cents, created_at")
      .eq("entity_type", "invoice")
      .eq("entity_id", invoiceId);
    if (error) throw new Error(error.message);
    type LinkRow = { movement_id: string; allocated_amount_cents: number; created_at: string };
    const rows = (links ?? []) as unknown as LinkRow[];
    if (rows.length === 0) return [];
    const { data: movs, error: mErr } = await this.scopedQuery(organizationId)
      .table("bank_movements")
      .select("id, booking_date, description")
      .in("id", [...new Set(rows.map((r) => r.movement_id))]);
    if (mErr) throw new Error(mErr.message);
    const byId = new Map(((movs ?? []) as unknown as { id: string; booking_date: string; description: string }[]).map((m) => [m.id, m]));
    return rows.map((r) => {
      const m = byId.get(r.movement_id);
      return {
        movementId: r.movement_id,
        linkedAt: new Date(r.created_at).toISOString(),
        bookingDate: m ? String(m.booking_date).slice(0, 10) : new Date(r.created_at).toISOString().slice(0, 10),
        description: m?.description ?? "Movimento",
        amountCents: Math.abs(Number(r.allocated_amount_cents)),
      };
    });
  }
}
