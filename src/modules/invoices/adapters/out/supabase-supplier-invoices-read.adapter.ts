import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  SupplierInvoiceListRowDto as SupplierInvoiceRow,
  SupplierInvoiceSummaryDto as SupplierInvoiceStats,
  SupplierPlanningInvoicesDto,
  SupplierPurchasedLineDto as SupplierPurchasedLine,
} from "../../domain/ports/in/supplier-read.port.js";
import type { SupplierInvoicesStorePort } from "../../domain/ports/out/supplier-invoices-store.port.js";

type SupplierInvoiceFilter = { startDate?: Date; endDate?: Date };

// Os valores monetários são guardados em cêntimos na tabela invoices (alinhado com InvoicesView).
const fromCents = (n: number): number => n / 100;

// Statuses que não entram no totalBilled nem invoiceCount (não são faturas confirmadas)
const EXCLUDED_FROM_BILLED = new Set(["cancelled", "draft_ai", "pending_review"]);
// Planeamento: mesmos critérios (faturas lançadas, sem rascunhos nem anuladas).
const EXCLUDED_STATUSES = ["cancelled", "draft_ai", "pending_review"];
// Statuses que representam valores em aberto (a pagar)
const PENDING_STATUSES = new Set(["pending", "overdue", "partial"]);
const IN_CHUNK = 200;

/**
 * Faturas do fornecedor para a financial-base (F6b-8): SQL vindo de `SupabaseSupplierInvoiceStatsAdapter` e da
 * parte das faturas de `SupabaseSupplierPlanningReadAdapter`, sem alterações. Os nomes dos artigos de stock e
 * das subcategorias juntam-se na financial-base. Só leitura.
 *
 * Nunca guarda um `SupabaseClient` — recebe o factory `createScopedQuery`
 * (`ScopedQueryFactory`) injectado pelo composition root e constrói um
 * `ScopedQuery` por chamada (D2).
 */
export class SupabaseSupplierInvoicesReadAdapter implements SupplierInvoicesStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async summariesForSuppliers(
    organizationId: OrganizationId,
    supplierIds: string[],
  ): Promise<SupplierInvoiceStats[]> {
    if (supplierIds.length === 0) return [];

    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("supplier_id, total_with_vat, status, invoice_date, paid_at")
      .in("supplier_id", supplierIds);

    if (error) throw new Error(error.message);

    // Inicializa mapa com stats zeradas para todos os IDs pedidos
    const statsMap = new Map<string, SupplierInvoiceStats>(
      supplierIds.map((id) => [
        id,
        {
          supplierId: id,
          invoiceCount: 0,
          totalBilled: 0,
          totalPaid: 0,
          totalPending: 0,
          lastInvoiceDate: null,
          lastPaymentDate: null,
        },
      ]),
    );

    for (const row of (data ?? []) as unknown as Array<{
      supplier_id: string;
      total_with_vat: number;
      status: string;
      invoice_date: string;
      paid_at: string | null;
    }>) {
      const stats = statsMap.get(row.supplier_id);
      if (!stats) continue;

      if (!EXCLUDED_FROM_BILLED.has(row.status)) {
        stats.invoiceCount++;
        stats.totalBilled += fromCents(row.total_with_vat);
        const invoiceDate = new Date(row.invoice_date);
        if (!stats.lastInvoiceDate || invoiceDate > stats.lastInvoiceDate) {
          stats.lastInvoiceDate = invoiceDate;
        }
      }

      if (row.status === "paid") {
        stats.totalPaid += fromCents(row.total_with_vat);
        if (row.paid_at) {
          const paidAt = new Date(row.paid_at);
          if (!stats.lastPaymentDate || paidAt > stats.lastPaymentDate) {
            stats.lastPaymentDate = paidAt;
          }
        }
      }

      if (PENDING_STATUSES.has(row.status)) {
        stats.totalPending += fromCents(row.total_with_vat);
      }
    }

    return Array.from(statsMap.values());
  }

  async listBySupplier(
    organizationId: OrganizationId,
    supplierId: string,
    filter?: SupplierInvoiceFilter,
  ): Promise<SupplierInvoiceRow[]> {
    let query = this.scopedQuery(organizationId)
      .table("invoices")
      .select(
        "id, invoice_number, invoice_date, due_date, subtotal_without_vat, total_vat, total_with_vat, document_type, status, paid_at, attachment_url",
      )
      .eq("supplier_id", supplierId)
      .neq("status", "draft_ai")
      .neq("status", "pending_review");

    if (filter?.startDate) {
      query = query.gte("invoice_date", filter.startDate.toISOString().slice(0, 10));
    }
    if (filter?.endDate) {
      query = query.lte("invoice_date", filter.endDate.toISOString().slice(0, 10));
    }

    query = query.order("invoice_date", { ascending: false });

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
      id: row.id as string,
      invoiceNumber: row.invoice_number as string,
      invoiceDate: new Date(row.invoice_date as string),
      dueDate: row.due_date ? new Date(row.due_date as string) : null,
      totalWithoutVat: fromCents(row.subtotal_without_vat as number),
      vatAmount: fromCents(row.total_vat as number),
      totalWithVat: fromCents(row.total_with_vat as number),
      documentType: (row.document_type as string | null) ?? "invoice",
      status: row.status as string,
      paidAt: row.paid_at ? new Date(row.paid_at as string) : null,
      attachmentUrl: (row.attachment_url as string | null) ?? null,
    }));
  }

  async purchasedLines(
    organizationId: OrganizationId,
    supplierId: string,
  ): Promise<SupplierPurchasedLine[]> {
    const inv = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, invoice_date, status")
      .eq("supplier_id", supplierId)
      .eq("document_type", "invoice");
    if (inv.error) throw new Error(inv.error.message);

    const invoiceDates = new Map<string, Date>();
    for (const row of (inv.data ?? []) as unknown as Array<{ id: string; invoice_date: string; status: string }>) {
      if (!EXCLUDED_FROM_BILLED.has(row.status)) invoiceDates.set(row.id, new Date(row.invoice_date));
    }
    if (invoiceDates.size === 0) return [];

    // Em lotes: um `in` com centenas de ids passaria o limite do URL do PostgREST.
    const lineRows: Array<{
      invoice_id: string;
      description: string;
      supplier_item_code: string | null;
      stock_item_id: string | null;
      unit_cost_without_vat: number;
      total_with_vat: number;
    }> = [];
    const ids = [...invoiceDates.keys()];
    for (let i = 0; i < ids.length; i += IN_CHUNK) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("invoice_lines")
        .select("invoice_id, description, supplier_item_code, stock_item_id, unit_cost_without_vat, total_with_vat")
        .in("invoice_id", ids.slice(i, i + IN_CHUNK));
      if (error) throw new Error(error.message);
      lineRows.push(...((data ?? []) as unknown as typeof lineRows));
    }

    return lineRows.map((l) => ({
      invoiceDate: invoiceDates.get(l.invoice_id)!,
      description: l.description,
      supplierItemCode: l.supplier_item_code,
      stockItemId: l.stock_item_id,
      unitCostWithoutVat: fromCents(l.unit_cost_without_vat),
      totalWithVat: fromCents(l.total_with_vat),
    }));
  }

  async planningInvoices(organizationId: OrganizationId, supplierId: string, since: string): Promise<SupplierPlanningInvoicesDto> {
    const db = () => this.scopedQuery(organizationId);

    const inv = await db()
      .table("invoices")
      .select("id, invoice_date, subtotal_without_vat, status")
      .eq("supplier_id", supplierId)
      .eq("document_type", "invoice")
      .gte("invoice_date", since);
    if (inv.error) throw new Error(inv.error.message);
    const invoices = ((inv.data ?? []) as unknown as Array<{ id: string; invoice_date: string; subtotal_without_vat: number; status: string }>)
      .filter((r) => !EXCLUDED_STATUSES.includes(r.status))
      .map((r) => ({ id: r.id, date: r.invoice_date.slice(0, 10), netCents: Number(r.subtotal_without_vat) || 0 }));
    if (invoices.length === 0) return { invoices, lines: [] };
    const invoiceIds = invoices.map((i) => i.id);

    const lineRows: Array<{ cost_center_category_id: string | null; total_with_vat: number; vat_amount: number }> = [];
    for (let i = 0; i < invoiceIds.length; i += IN_CHUNK) {
      const r = await db().table("invoice_lines").select("cost_center_category_id, total_with_vat, vat_amount").in("invoice_id", invoiceIds.slice(i, i + IN_CHUNK));
      if (r.error) throw new Error(r.error.message);
      lineRows.push(...((r.data ?? []) as unknown as typeof lineRows));
    }
    const lines = lineRows.map((l) => ({
      categoryId: l.cost_center_category_id,
      netCents: (Number(l.total_with_vat) || 0) - (Number(l.vat_amount) || 0),
    }));

    return { invoices, lines };
  }
}
