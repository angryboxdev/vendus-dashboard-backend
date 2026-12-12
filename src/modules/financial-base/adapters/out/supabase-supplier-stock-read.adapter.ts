import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { SupplierStockPurchase, SupplierStockReadPort } from "../../domain/ports/out/supplier-stock-read.port.js";

// Compras por rever que nunca darão entrada no stock.
const EXCLUDED_REVIEW_STATUSES = new Set(["cancelled", "excluded"]);
const IN_CHUNK = 200;

/**
 * PROVISÓRIO («porta aberta», F6b-8): lê `stock_items`, `stock_purchase_reviews` e `stock_review_lines` do Stock
 * diretamente — a única leitura cruzada que fica na financial-base, por decisão do utilizador (2026-12-12).
 * SQL vindo de `SupabaseSupplierInvoiceStatsAdapter`/`SupabaseSupplierPlanningReadAdapter`, sem alterações.
 * Substituir por um adapter que delegue na porta de entrada do módulo de Stock quando se tratar dele.
 */
export class SupabaseSupplierStockReadAdapter implements SupplierStockReadPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async itemNames(organizationId: OrganizationId, stockItemIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let i = 0; i < stockItemIds.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("stock_items")
        .select("id, name")
        .in("id", stockItemIds.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      for (const s of (data ?? []) as unknown as Array<{ id: string; name: string }>) names.set(s.id, s.name);
    }
    return names;
  }

  async purchasesForInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<SupplierStockPurchase[]> {
    const db = () => this.scopedQuery(organizationId);

    const reviews = (await this.chunked(invoiceIds, async (ids) => {
      const r = await db().table("stock_purchase_reviews").select("id, invoice_id, status").in("invoice_id", ids);
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as unknown as Array<{ id: string; invoice_id: string; status: string }>;
    })).filter((r) => !EXCLUDED_REVIEW_STATUSES.has(r.status));
    const invoiceByReview = new Map(reviews.map((r) => [r.id, r.invoice_id]));

    const reviewLines = await this.chunked(reviews.map((r) => r.id), async (ids) => {
      const r = await db()
        .table("stock_review_lines")
        .select("review_id, stock_item_id, unit_cost_per_base_unit_without_vat")
        .in("review_id", ids)
        .in("resolution_type", ["existing_item", "new_item"])
        .not("unit_cost_per_base_unit_without_vat", "is", null);
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as unknown as Array<{ review_id: string; stock_item_id: string; unit_cost_per_base_unit_without_vat: number }>;
    });
    const itemIds = [...new Set(reviewLines.map((l) => l.stock_item_id))];
    const items = new Map<string, { name: string; base_unit: string }>();
    for (const rows of await this.chunked(itemIds, async (ids) => {
      const r = await db().table("stock_items").select("id, name, base_unit").in("id", ids);
      if (r.error) throw new Error(r.error.message);
      return [(r.data ?? []) as unknown as Array<{ id: string; name: string; base_unit: string }>];
    })) for (const it of rows) items.set(it.id, it);

    return reviewLines
      .filter((l) => items.has(l.stock_item_id))
      .map((l) => ({
        invoiceId: invoiceByReview.get(l.review_id)!,
        stockItemId: l.stock_item_id,
        itemName: items.get(l.stock_item_id)!.name,
        baseUnit: items.get(l.stock_item_id)!.base_unit,
        unitCostPerBaseUnitCents: Number(l.unit_cost_per_base_unit_without_vat),
      }));
  }

  private async chunked<T>(ids: string[], run: (ids: string[]) => Promise<T[]>): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) out.push(...(await run(ids.slice(i, i + IN_CHUNK))));
    return out;
  }
}
