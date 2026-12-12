import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  InvoiceBankMatchDto,
  InvoiceRepairRowDto,
} from "../../domain/ports/in/bank-match-read.port.js";
import type { InvoiceBankMatchStorePort } from "../../domain/ports/out/invoice-bank-match-store.port.js";

/** `invoices` (só leitura) para a conciliação bancária. SQL vindo do bank-statements (F6b-4), igual. */
export class SupabaseInvoiceBankMatchReadAdapter implements InvoiceBankMatchStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  private mapRow(row: Record<string, unknown>): InvoiceBankMatchDto {
    return {
      id: row.id as string,
      supplierId: (row.supplier_id as string | null) ?? null,
      supplierName: row.supplier_name as string,
      invoiceNumber: row.invoice_number as string,
      totalWithVat: row.total_with_vat as number,
      invoiceDate: row.invoice_date as string,
      dueDate: (row.due_date as string | null) ?? null,
      paidAt: (row.paid_at as string | null) ?? null,
      status: row.status as string,
      currency: (row.currency as string | null) ?? "EUR",
      documentType: (row.document_type as "invoice" | "credit_note" | null) ?? "invoice",
      paymentGroupId: (row.payment_group_id as string | null | undefined) ?? null,
      ...(typeof row.reconciliation_status === "string" && { reconciliationStatus: row.reconciliation_status }),
      ...("payment_channel" in row && { paymentChannel: (row.payment_channel as string | null) ?? null }),
      ...("payment_method" in row && { paymentMethod: (row.payment_method as string | null) ?? null }),
      ...("payment_bank_account_id" in row && { paymentBankAccountId: (row.payment_bank_account_id as string | null) ?? null }),
    };
  }

  async findPaymentGroupDocuments(
    organizationId: OrganizationId,
    opts: { currency: string; dateFrom: string; dateTo: string },
  ): Promise<InvoiceBankMatchDto[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, total_with_vat, invoice_date, due_date, paid_at, status, currency, document_type, payment_group_id")
      .not("payment_group_id", "is", null)
      .eq("currency", opts.currency)
      .neq("reconciliation_status", "reconciled")
      .not("status", "in", "(cancelled,draft_ai)")
      .or(
        `and(due_date.gte.${opts.dateFrom},due_date.lte.${opts.dateTo}),and(invoice_date.gte.${opts.dateFrom},invoice_date.lte.${opts.dateTo})`
      )
      .order("invoice_date", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async findByIds(organizationId: OrganizationId, ids: string[]): Promise<InvoiceBankMatchDto[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, total_with_vat, invoice_date, due_date, paid_at, status, currency, document_type, reconciliation_status, payment_channel, payment_method, payment_bank_account_id")
      .in("id", ids);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async findBySupplier(
    organizationId: OrganizationId,
    opts: { supplierId: string; currency: string; maxDate: string }
  ): Promise<InvoiceBankMatchDto[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, total_with_vat, invoice_date, due_date, paid_at, status, currency, document_type")
      .eq("supplier_id", opts.supplierId)
      .eq("currency", opts.currency)
      .in("document_type", ["invoice", "credit_note"])
      .neq("reconciliation_status", "reconciled")
      .not("status", "in", "(cancelled,draft_ai)")
      .lte("invoice_date", opts.maxDate)
      .order("invoice_date", { ascending: false })
      .limit(200);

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
  ): Promise<InvoiceBankMatchDto[]> {
    const tolerance = opts.toleranceCents ?? 0;
    const min = opts.amountCents - tolerance;
    const max = opts.amountCents + tolerance;

    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, total_with_vat, invoice_date, due_date, paid_at, status, currency, document_type, payment_channel, payment_method")
      // Notas de crédito nunca são sugeridas neste caminho de candidato único
      // — o caminho de liquidação agrupada (`findBySupplier`) é que as inclui
      // deliberadamente. Mantido tal como estava (ver README): o total
      // negativo já cairia fora da janela [min,max] para um amountCents
      // positivo, mas o filtro explícito deixa a regra clara e não depende
      // disso.
      .eq("document_type", "invoice")
      .gte("total_with_vat", min)
      .lte("total_with_vat", max)
      .neq("reconciliation_status", "reconciled")
      // Anuladas e rascunhos por rever nunca são candidatas (2026-12-06).
      .not("status", "in", "(cancelled,draft_ai)")
      .or(
        `and(paid_at.gte.${opts.dateFrom},paid_at.lte.${opts.dateTo}),and(due_date.gte.${opts.dateFrom},due_date.lte.${opts.dateTo}),and(invoice_date.gte.${opts.dateFrom},invoice_date.lte.${opts.dateTo})`
      );

    if (error) throw new Error(error.message);

    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async findAwaitingBankConfirmation(organizationId: OrganizationId, paidFrom: string): Promise<InvoiceBankMatchDto[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, total_with_vat, invoice_date, due_date, paid_at, status, currency, document_type, reconciliation_status, payment_channel, payment_method, payment_bank_account_id")
      .eq("status", "paid")
      .eq("document_type", "invoice")
      .neq("reconciliation_status", "reconciled")
      // Sem data de pagamento conta a da fatura (a mesma regra do estado de pagamento).
      .or(`paid_at.gte.${paidFrom},and(paid_at.is.null,invoice_date.gte.${paidFrom})`)
      .order("paid_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => this.mapRow(row as unknown as Record<string, unknown>));
  }

  async listForReconciliationRepair(organizationId: OrganizationId): Promise<InvoiceRepairRowDto[]> {
    const PAGE = 1000;
    const rows: InvoiceRepairRowDto[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.scopedQuery(organizationId).table("invoices").select("id, status, reconciliation_status, total_with_vat")
        .not("status", "in", "(cancelled,draft_ai)").order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as unknown as Array<{ id: string; status: string; reconciliation_status: string; total_with_vat: number }>;
      rows.push(...page.map((i) => ({ id: i.id, status: i.status, reconciliationStatus: i.reconciliation_status, totalWithVatCents: i.total_with_vat })));
      if (page.length < PAGE) break;
    }
    return rows;
  }
}
