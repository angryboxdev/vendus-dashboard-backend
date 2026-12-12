import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { PayableInvoiceDto } from "../../domain/ports/in/payable-read.port.js";
import type { PayableInvoiceStorePort } from "../../domain/ports/out/payable-invoice-store.port.js";

/** Fatura por id para as contas a pagar (SQL vindo do payable-entries, F6b-7, sem alterações). Só leitura. */
export class SupabasePayableInvoiceReadAdapter implements PayableInvoiceStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findById(organizationId: OrganizationId, id: string): Promise<PayableInvoiceDto | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("id, supplier_id, supplier_name, invoice_number, due_date, total_with_vat, status")
      .eq("id", id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    const row = data as unknown as Record<string, unknown>;
    return {
      id: row.id as string,
      supplierId: (row.supplier_id as string | null) ?? null,
      supplierName: row.supplier_name as string,
      invoiceNumber: row.invoice_number as string,
      dueDate: (row.due_date as string | null) ?? null,
      totalWithVat: row.total_with_vat as number,
      status: row.status as string,
    };
  }
}
