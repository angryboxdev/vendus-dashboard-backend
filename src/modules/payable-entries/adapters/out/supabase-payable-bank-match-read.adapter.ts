import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  PayableBankMatchDto,
} from "../../domain/ports/in/bank-match-read.port.js";
import type { PayableBankMatchStorePort } from "../../domain/ports/out/payable-bank-match-store.port.js";

/** `payable_entries` (só leitura) para a conciliação bancária. SQL vindo do bank-statements (F6b-4), igual. */
export class SupabasePayableBankMatchReadAdapter implements PayableBankMatchStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  private mapRow(row: Record<string, unknown>): PayableBankMatchDto {
    return {
      id: row.id as string,
      supplierId: (row.supplier_id as string | null) ?? null,
      supplierName: row.supplier_name as string,
      description: row.description as string,
      amount: row.amount as number,
      dueDate: row.due_date as string,
      status: row.status as string,
      invoiceId: (row.invoice_id as string | null) ?? null,
    };
  }

  async findByIds(
    organizationId: OrganizationId,
    ids: string[]
  ): Promise<PayableBankMatchDto[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("payable_entries")
      .select("id, supplier_id, supplier_name, description, amount, due_date, status, invoice_id")
      .in("id", ids);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async findCandidates(
    organizationId: OrganizationId,
    opts: {
      amountCents: number;
      dateFrom: string;
      dateTo: string;
      toleranceCents?: number;
    }
  ): Promise<PayableBankMatchDto[]> {
    const tolerance = opts.toleranceCents ?? 0;
    const min = opts.amountCents - tolerance;
    const max = opts.amountCents + tolerance;

    const { data, error } = await this.scopedQuery(organizationId)
      .table("payable_entries")
      .select("id, supplier_id, supplier_name, description, amount, due_date, status, invoice_id")
      .gte("amount", min)
      .lte("amount", max)
      .gte("due_date", opts.dateFrom)
      .lte("due_date", opts.dateTo)
      // Contrato do port: só pendentes/em atraso — pagas e anuladas voltavam a ser sugeridas.
      .not("status", "in", "(paid,cancelled)");

    if (error) throw new Error(error.message);

    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async listInvoiceLinks(organizationId: OrganizationId): Promise<{ id: string; invoiceId: string }[]> {
    const PAGE = 1000;
    const rows: { id: string; invoiceId: string }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.scopedQuery(organizationId).table("payable_entries").select("id, invoice_id")
        .not("invoice_id", "is", null).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as unknown as Array<{ id: string; invoice_id: string }>;
      rows.push(...page.map((e) => ({ id: e.id, invoiceId: e.invoice_id })));
      if (page.length < PAGE) break;
    }
    return rows;
  }
}
