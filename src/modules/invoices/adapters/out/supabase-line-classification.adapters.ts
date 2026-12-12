import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { ConfirmedLineHistoryPort } from "../../domain/ports/out/line-classification.ports.js";
import type { ConfirmedLine } from "../../domain/services/classification/line-classifier.js";

const CONFIRMED_STATUSES = ["pending", "paid", "overdue", "review"];

/**
 * Linhas de faturas confirmadas (nunca rascunhos nem canceladas) do fornecedor,
 * com subcategoria — a «memória» da classificação. Mais recentes primeiro.
 */
export class SupabaseConfirmedLineHistoryAdapter implements ConfirmedLineHistoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async forSupplier(organizationId: OrganizationId, supplierId: string, limit: number): Promise<ConfirmedLine[]> {
    const inv = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, invoice_date, created_at")
      .eq("supplier_id", supplierId)
      .in("status", CONFIRMED_STATUSES)
      .order("invoice_date", { ascending: false })
      .limit(100);
    if (inv.error) throw new Error(inv.error.message);
    const rows = (inv.data ?? []) as unknown as { id: string; invoice_date: string | null; created_at: string | null }[];
    // Ordem da decisão = data do documento (desempate: entrada). Não `updated_at`: muda com pagamentos e
    // conciliações, e uma fatura antiga paga depois passaria à frente da correção mais recente.
    const decidedAt = new Map(rows.map((r) => [r.id, r.invoice_date ? `${String(r.invoice_date).slice(0, 10)}|${r.created_at ? new Date(r.created_at).toISOString() : ""}` : null]));
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const lines = await this.scopedQuery(organizationId)
      .table("invoice_lines")
      .select("invoice_id, description, supplier_item_code, cost_center_category_id")
      .in("invoice_id", ids)
      .not("cost_center_category_id", "is", null)
      .limit(limit);
    if (lines.error) throw new Error(lines.error.message);
    return ((lines.data ?? []) as unknown as { invoice_id: string; description: string; supplier_item_code: string | null; cost_center_category_id: string }[]).map((l) => ({
      supplierCode: l.supplier_item_code,
      description: l.description,
      categoryId: l.cost_center_category_id,
      decidedAt: decidedAt.get(l.invoice_id) ?? null,
    }));
  }
}
