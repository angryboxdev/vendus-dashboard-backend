import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoiceBankLinkDto } from "../../domain/ports/in/invoice-bank-access.port.js";
import type { InvoiceBankAccessStorePort } from "../../domain/ports/out/invoice-bank-access-store.port.js";

const PAGE = 1000;

/** O PostgREST devolve no máximo 1000 linhas por pedido: lê todas as páginas. */
async function readAllPages(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return all;
  }
}

/**
 * Ligações e movimentos para as Faturas: histórico, limpeza ao apagar, renumeração e valores ligados.
 * SQL vindo do módulo invoices (F6b-6), igual (eram três adapters lá).
 */
export class SupabaseInvoiceBankAccessAdapter implements InvoiceBankAccessStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async listLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLinkDto[]> {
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

  async allocatedByEntity(organizationId: OrganizationId): Promise<{ invoice: Map<string, number>; payable: Map<string, number> }> {
    const data = await readAllPages((from, to) =>
      this.scopedQuery(organizationId).table("bank_movement_entity_links").select("entity_type, entity_id, allocated_amount_cents").in("entity_type", ["invoice", "payable_entry"]).order("id").range(from, to),
    );
    const invoice = new Map<string, number>();
    const payable = new Map<string, number>();
    for (const r of (data ?? []) as unknown as { entity_type: string; entity_id: string; allocated_amount_cents: number }[]) {
      const m = r.entity_type === "invoice" ? invoice : payable;
      m.set(r.entity_id, (m.get(r.entity_id) ?? 0) + Number(r.allocated_amount_cents));
    }
    return { invoice, payable };
  }

  async removeLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    // 1. Recolher os movement_ids afectados antes de apagar
    const { data: links, error: fetchErr } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select("movement_id")
      .eq("entity_type", "invoice")
      .eq("entity_id", invoiceId);
    if (fetchErr) throw new Error(fetchErr.message);

    const linkRows = (links ?? []) as unknown as Record<string, unknown>[];
    const affectedMovementIds = [...new Set(linkRows.map((l) => l.movement_id as string))];

    // 2. Apagar os links da fatura
    const { error: deleteErr } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .delete()
      .eq("entity_type", "invoice")
      .eq("entity_id", invoiceId);
    if (deleteErr) throw new Error(deleteErr.message);

    // 3. Recalcular e actualizar o estado de conciliação de cada movimento afectado
    if (affectedMovementIds.length === 0) return;
    await this.recalculateMovementStatuses(organizationId, affectedMovementIds);
  }

  async renumberLinksForInvoice(organizationId: OrganizationId, invoiceId: string, newLabel: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .update({ entity_label: newLabel })
      .eq("entity_type", "invoice")
      .eq("entity_id", invoiceId);
    if (error) throw new Error(error.message);
  }

  private async recalculateMovementStatuses(organizationId: OrganizationId, movementIds: string[]): Promise<void> {
    const now = new Date().toISOString();

    // Buscar links restantes agrupados por movement_id
    const { data: remainingLinks, error: linksErr } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select("movement_id")
      .in("entity_type", ["invoice", "payable_entry"])
      .in("movement_id", movementIds);
    if (linksErr) throw new Error(linksErr.message);

    const linkCountByMovement = new Map<string, number>();
    for (const id of movementIds) linkCountByMovement.set(id, 0);
    for (const link of (remainingLinks ?? []) as unknown as Record<string, unknown>[]) {
      const movementId = link.movement_id as string;
      linkCountByMovement.set(movementId, (linkCountByMovement.get(movementId) ?? 0) + 1);
    }

    // Buscar tipo dos movimentos (debit/credit)
    const { data: movements, error: movErr } = await this.scopedQuery(organizationId)
      .table("bank_movements")
      .select("id, movement_type")
      .in("id", movementIds);
    if (movErr) throw new Error(movErr.message);

    for (const mov of (movements ?? []) as unknown as Record<string, unknown>[]) {
      const movId = mov.id as string;
      const remaining = linkCountByMovement.get(movId) ?? 0;

      if (remaining === 0) {
        // Sem ligações — reset total
        const resetStatus = mov.movement_type === "debit" ? "saida_nao_justificada" : "conciliado_sem_fatura";
        const { error } = await this.scopedQuery(organizationId)
          .table("bank_movements")
          .update({
            reconciliation_status: resetStatus,
            justification_type: null,
            matched_entity_type: null,
            matched_entity_id: null,
            requires_document: false,
            confidence_score: null,
            reconciliation_amount_diff: null,
            updated_at: now,
          })
          .eq("id", movId);
        if (error) throw new Error(error.message);
      } else {
        // Ainda tem outras ligações — parcialmente conciliado
        const { error } = await this.scopedQuery(organizationId)
          .table("bank_movements")
          .update({ reconciliation_status: "conciliado_parcial", updated_at: now })
          .eq("id", movId);
        if (error) throw new Error(error.message);
      }
    }
  }
}
