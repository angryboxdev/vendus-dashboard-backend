import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { TableName } from "../../../../infra/scoped-db/table-registry.js";
import type { InvoiceCategoryDataDto, InvoiceCategoryWeightDto } from "../../domain/ports/in/finance-read.ports.js";
import type { InvoiceFinanceStorePort } from "../../domain/ports/out/invoice-finance-store.port.js";

const IN_CHUNK = 200;
/** Faturas lidas no máximo (as mais recentes) — chega para 10 por categoria num restaurante. */
const MAX_ROWS = 2000;
/** Estados que não contam no IVA médio: rascunhos por rever e anuladas. */
const IGNORED_STATUSES = "(draft_ai,pending_review,review,cancelled)";
/** Estados de uma fatura válida ainda não paga. */
const UNPAID_STATUSES = ["pending", "overdue"];

interface InvoiceRow {
  id: string;
  line_detail_mode: string | null;
  cost_center_group_id: string | null;
  cost_center_category_id: string | null;
  subtotal_without_vat: number | string | null;
  total_with_vat: number | string | null;
  invoice_date: string | null;
  competence_date: string | null;
  supplier_name: string | null;
  invoice_number: string | null;
}

/** Sem IVA ÷ com IVA; null quando não há total (não se sabe o IVA). */
function ratio(net: number, gross: number): number | null {
  return gross > 0 && net >= 0 ? Math.min(1, net / gross) : null;
}

/** Leituras (só leitura) das faturas para o Fluxo de caixa / DRE. SQL vindo do módulo cash-flow (F6b-3), igual. */
export class SupabaseInvoiceFinanceReadAdapter implements InvoiceFinanceStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async unpaidInPeriod(organizationId: OrganizationId, from: string, to: string): Promise<{ id: string; totalCents: number }[]> {
    const base = () =>
      this.scopedQuery(organizationId)
        .table("invoices")
        .select("id, total_with_vat")
        .in("status", UNPAID_STATUSES)
        .gt("total_with_vat", 0);
    const [withCompetence, byInvoiceDate] = await Promise.all([
      base().gte("competence_date", from).lte("competence_date", to),
      base().is("competence_date", null).gte("invoice_date", from).lte("invoice_date", to),
    ]);
    for (const r of [withCompetence, byInvoiceDate]) if (r.error) throw new Error(r.error.message);
    const rows = [...(withCompetence.data ?? []), ...(byInvoiceDate.data ?? [])] as unknown as { id: string; total_with_vat: number | string }[];
    // Valores das faturas já em cêntimos (bigint).
    return rows.map((r) => ({ id: r.id, totalCents: Math.round(Number(r.total_with_vat)) }));
  }

  async recentNetRatios(organizationId: OrganizationId, until: string, sample: number): Promise<Map<string, number>> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("cost_center_category_id, subtotal_without_vat, total_with_vat")
      .not("cost_center_category_id", "is", null)
      .not("status", "in", IGNORED_STATUSES)
      .gt("total_with_vat", 0)
      .lte("invoice_date", until)
      .order("invoice_date", { ascending: false })
      .limit(MAX_ROWS);
    if (error) throw new Error(error.message);

    type Row = { cost_center_category_id: string; subtotal_without_vat: number | string | null; total_with_vat: number | string | null };
    const acc = new Map<string, { n: number; net: number; gross: number }>();
    for (const r of (data ?? []) as unknown as Row[]) {
      const a = acc.get(r.cost_center_category_id) ?? { n: 0, net: 0, gross: 0 };
      if (a.n >= sample) continue;
      const net = Number(r.subtotal_without_vat ?? 0);
      const gross = Number(r.total_with_vat ?? 0);
      if (!(gross > 0) || net < 0 || net > gross) continue;
      acc.set(r.cost_center_category_id, { n: a.n + 1, net: a.net + net, gross: a.gross + gross });
    }
    return new Map([...acc.entries()].filter(([, a]) => a.gross > 0).map(([id, a]) => [id, a.net / a.gross]));
  }

  async categoryData(organizationId: OrganizationId, ids: string[]): Promise<Map<string, InvoiceCategoryDataDto>> {
    const rows = await this.select<InvoiceRow>(
      organizationId,
      "invoices",
      "id, line_detail_mode, cost_center_group_id, cost_center_category_id, subtotal_without_vat, total_with_vat, invoice_date, competence_date, supplier_name, invoice_number",
      "id",
      ids,
    );
    const byValues = rows.filter((r) => r.line_detail_mode === "by_values").map((r) => r.id);
    const detailed = rows.filter((r) => r.line_detail_mode === "detailed").map((r) => r.id);

    const [allocationRows, lineRows] = await Promise.all([
      this.select<{ invoice_id: string; cost_center_group_id: string | null; cost_center_category_id: string | null; net_cents: number }>(
        organizationId, "invoice_allocations", "invoice_id, cost_center_group_id, cost_center_category_id, net_cents", "invoice_id", byValues,
      ),
      this.select<{ invoice_id: string; cost_center_id: string | null; cost_center_category_id: string | null; total_with_vat: number; vat_amount: number }>(
        organizationId, "invoice_lines", "invoice_id, cost_center_id, cost_center_category_id, total_with_vat, vat_amount", "invoice_id", detailed,
      ),
    ]);

    const group = <T extends { invoice_id: string }>(list: T[], toWeight: (r: T) => InvoiceCategoryWeightDto) => {
      const out = new Map<string, InvoiceCategoryWeightDto[]>();
      for (const r of list) out.set(r.invoice_id, [...(out.get(r.invoice_id) ?? []), toWeight(r)]);
      return out;
    };
    const allocations = group(allocationRows, (a) => ({
      groupId: a.cost_center_group_id,
      categoryId: a.cost_center_category_id,
      weight: Math.abs(Number(a.net_cents)),
    }));
    const lines = group(lineRows, (l) => ({
      groupId: l.cost_center_id,
      categoryId: l.cost_center_category_id,
      weight: Math.abs(Number(l.total_with_vat) - Number(l.vat_amount)),
      netRatio: ratio(Math.abs(Number(l.total_with_vat) - Number(l.vat_amount)), Math.abs(Number(l.total_with_vat))),
    }));

    return new Map(
      rows.map((r) => [
        r.id,
        {
          mode: r.line_detail_mode === "by_values" || r.line_detail_mode === "detailed" ? r.line_detail_mode : "simple",
          groupId: r.cost_center_group_id,
          categoryId: r.cost_center_category_id,
          netRatio: ratio(Math.abs(Number(r.subtotal_without_vat ?? 0)), Math.abs(Number(r.total_with_vat ?? 0))),
          allocations: allocations.get(r.id) ?? [],
          lines: lines.get(r.id) ?? [],
          date: r.competence_date ?? r.invoice_date,
          label: [r.supplier_name, r.invoice_number].filter(Boolean).join(" · ") || null,
        },
      ]),
    );
  }

  private async select<T>(organizationId: OrganizationId, table: TableName, columns: string, column: string, ids: string[]): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table(table)
        .select(columns)
        .in(column, ids.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as unknown as T[]));
    }
    return out;
  }
}
