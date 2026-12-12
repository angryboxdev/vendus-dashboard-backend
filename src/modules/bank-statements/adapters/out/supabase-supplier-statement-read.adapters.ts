import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { InvoicePaymentLinkDto } from "../../domain/ports/in/supplier-statement-read.ports.js";
import type { AccountStatementsCountStorePort, InvoicePaymentLinksStorePort } from "../../domain/ports/out/supplier-statement-store.ports.js";

interface LinkRow {
  entity_id: string;
  movement_id: string;
  allocated_amount_cents: number;
  bank_movements: { booking_date: string } | null;
}

/**
 * Pagamentos das faturas (ligações `invoice` + data do movimento) para o extrato do fornecedor da financial-base.
 * SQL vindo de lá (F6b-8), sem alterações. Só leitura.
 */
export class SupabaseInvoicePaymentLinksAdapter implements InvoicePaymentLinksStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findByInvoiceIds(organizationId: OrganizationId, invoiceIds: string[]): Promise<InvoicePaymentLinkDto[]> {
    if (invoiceIds.length === 0) return [];

    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_entity_links")
      .select("entity_id, movement_id, allocated_amount_cents, bank_movements!bank_movement_entity_links_movement_id_fkey(booking_date)")
      .eq("entity_type", "invoice")
      .in("entity_id", invoiceIds);
    if (error) throw new Error(error.message);

    return ((data ?? []) as unknown as LinkRow[])
      .filter((row) => row.bank_movements != null)
      .map((row) => ({
        invoiceId: row.entity_id,
        movementId: row.movement_id,
        date: new Date(row.bank_movements!.booking_date),
        amount: row.allocated_amount_cents / 100,
      }));
  }
}

/** Extratos importados de uma conta, para o bank-accounts (SQL vindo de lá, F6b-8, sem alterações). Só leitura. */
export class SupabaseAccountStatementsCountAdapter implements AccountStatementsCountStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async countForAccount(organizationId: OrganizationId, accountId: string): Promise<number> {
    const { count, error } = await this.scopedQuery(organizationId)
      .table("bank_statement_imports")
      .select("id", { count: "exact", head: true })
      .eq("bank_account_id", accountId);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
}
