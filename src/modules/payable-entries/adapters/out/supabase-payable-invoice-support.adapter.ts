import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { LedgerPayableDto, PayableObligationDto } from "../../domain/ports/in/invoice-support.port.js";
import type { PayableInvoiceSupportStorePort } from "../../domain/ports/out/invoice-support-store.port.js";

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

/** `payable_entries` (só leitura) para as Faturas. SQL vindo do módulo invoices (F6b-6), igual. */
export class SupabasePayableInvoiceSupportAdapter implements PayableInvoiceSupportStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async listActivePayables(organizationId: OrganizationId): Promise<LedgerPayableDto[]> {
    const data = await readAllPages((from, to) =>
      this.scopedQuery(organizationId)
        .table("payable_entries")
        .select("id, invoice_id, status, amount, due_date, supplier_id, supplier_name, description")
        .neq("status", "cancelled")
        .order("id")
        .range(from, to),
    );
    type Row = { id: string; invoice_id: string | null; status: string; amount: number; due_date: string | null; supplier_id: string | null; supplier_name: string; description: string };
    return ((data ?? []) as unknown as Row[]).map((r) => ({
      id: r.id,
      invoiceId: r.invoice_id,
      status: r.status,
      amountCents: Number(r.amount),
      dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
      supplierId: r.supplier_id,
      supplierName: r.supplier_name,
      description: r.description,
    }));
  }

  async findObligationCandidates(organizationId: OrganizationId, query: { amountCents: number | null; numberPrefixes: string[] }): Promise<PayableObligationDto[]> {
    const payableFilters = [
      ...(query.amountCents !== null ? [`amount.eq.${query.amountCents}`] : []),
      ...query.numberPrefixes.map((p) => `description.ilike.%${p}%`),
    ];
    if (!payableFilters.length) return [];
    const pay = await this.scopedQuery(organizationId)
      .table("payable_entries")
      .select("id, invoice_id, description, supplier_name, amount, due_date, status")
      .or(payableFilters.join(","))
      .limit(200);
    if (pay.error) throw new Error(pay.error.message);
    type PayRow = { id: string; invoice_id: string | null; description: string; supplier_name: string; amount: number; due_date: string | null; status: string };
    return ((pay.data ?? []) as unknown as PayRow[]).map((r) => ({
      id: r.id,
      invoiceId: r.invoice_id,
      description: r.description,
      supplierName: r.supplier_name,
      amountCents: Number(r.amount),
      dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
      status: r.status,
    }));
  }
}
