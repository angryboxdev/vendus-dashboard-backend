import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  SupplierInvoiceFilter,
  SupplierInvoiceRow,
  SupplierInvoiceStats,
  SupplierInvoiceStatsPort,
  SupplierPurchasedLine,
} from "../../domain/ports/out/supplier-invoice-stats.port.js";
import type { SupplierPlanningReadModel, SupplierPlanningReadPort } from "../../domain/ports/out/supplier-planning-read.port.js";
import type { InvoicePayment, InvoicePaymentReadPort } from "../../domain/ports/out/invoice-payment-read.port.js";
import type { SupplierStockReadPort } from "../../domain/ports/out/supplier-stock-read.port.js";
import type { SupplierInvoicesReadPort } from "../../../invoices/domain/ports/in/supplier-read.port.js";
import type { InvoicePaymentLinksPort } from "../../../bank-statements/domain/ports/in/supplier-statement-read.ports.js";

/**
 * F6b-8: a ficha e o extrato do fornecedor leem as faturas pelo módulo invoices e os pagamentos pelo
 * bank-statements (portas ligadas em `server.ts`), nunca pelas tabelas. O Stock entra pela `SupplierStockReadPort`
 * («porta aberta»). O SQL foi movido sem alterações.
 */

const IN_CHUNK = 200;

/** Totais, lista e linhas compradas do fornecedor — invoices (+ nomes dos artigos pelo Stock). */
export class OwnersSupplierInvoiceStatsAdapter implements SupplierInvoiceStatsPort {
  constructor(
    private readonly invoices: SupplierInvoicesReadPort,
    private readonly stock: SupplierStockReadPort,
  ) {}

  getSummariesForSuppliers(organizationId: OrganizationId, supplierIds: string[]): Promise<SupplierInvoiceStats[]> {
    return this.invoices.summariesForSuppliers(organizationId, supplierIds);
  }

  listInvoicesBySupplier(organizationId: OrganizationId, supplierId: string, filter?: SupplierInvoiceFilter): Promise<SupplierInvoiceRow[]> {
    return this.invoices.listBySupplier(organizationId, supplierId, filter);
  }

  async listPurchasedLinesBySupplier(organizationId: OrganizationId, supplierId: string): Promise<SupplierPurchasedLine[]> {
    const lines = await this.invoices.purchasedLines(organizationId, supplierId);
    if (lines.length === 0) return [];
    const stockIds = [...new Set(lines.map((l) => l.stockItemId).filter((id): id is string => !!id))];
    const stockNames = await this.stock.itemNames(organizationId, stockIds);
    return lines.map((l) => ({
      invoiceDate: l.invoiceDate,
      description: l.description,
      supplierItemCode: l.supplierItemCode,
      stockItemId: l.stockItemId,
      stockItemName: l.stockItemId ? (stockNames.get(l.stockItemId) ?? null) : null,
      unitCostWithoutVat: l.unitCostWithoutVat,
      totalWithVat: l.totalWithVat,
    }));
  }
}

/**
 * Planeamento do fornecedor — faturas e linhas pelo invoices, nomes das subcategorias desta tabela
 * (`cost_center_categories`, do próprio módulo) e compras de stock pela `SupplierStockReadPort`.
 */
export class OwnersSupplierPlanningReadAdapter implements SupplierPlanningReadPort {
  constructor(
    private readonly scopedQuery: ScopedQueryFactory,
    private readonly invoices: SupplierInvoicesReadPort,
    private readonly stock: SupplierStockReadPort,
  ) {}

  async read(organizationId: OrganizationId, supplierId: string, since: string): Promise<SupplierPlanningReadModel> {
    const { invoices, lines: lineRows } = await this.invoices.planningInvoices(organizationId, supplierId, since);
    if (invoices.length === 0) return { invoices, lines: [], stockPurchases: [] };
    const dateByInvoice = new Map(invoices.map((i) => [i.id, i.date]));

    const categoryIds = [...new Set(lineRows.map((l) => l.categoryId).filter((id): id is string => !!id))];
    const categoryNames = new Map<string, string>();
    for (let i = 0; i < categoryIds.length; i += IN_CHUNK) {
      const r = await this.scopedQuery(organizationId).table("cost_center_categories").select("id, name").in("id", categoryIds.slice(i, i + IN_CHUNK));
      if (r.error) throw new Error(r.error.message);
      for (const c of (r.data ?? []) as unknown as Array<{ id: string; name: string }>) categoryNames.set(c.id, c.name);
    }
    const lines = lineRows.map((l) => ({
      categoryId: l.categoryId,
      categoryName: l.categoryId ? categoryNames.get(l.categoryId) ?? null : null,
      netCents: l.netCents,
    }));

    const purchases = await this.stock.purchasesForInvoices(organizationId, invoices.map((i) => i.id));
    const stockPurchases = purchases.map((p) => ({
      stockItemId: p.stockItemId,
      itemName: p.itemName,
      baseUnit: p.baseUnit,
      date: dateByInvoice.get(p.invoiceId)!,
      unitCostPerBaseUnitCents: p.unitCostPerBaseUnitCents,
    }));

    return { invoices, lines, stockPurchases };
  }
}

/** Pagamentos reais das faturas (extrato do fornecedor) — bank-statements. */
export class BankStatementsInvoicePaymentReadAdapter implements InvoicePaymentReadPort {
  constructor(private readonly links: InvoicePaymentLinksPort) {}

  findByInvoiceIds(organizationId: OrganizationId, invoiceIds: string[]): Promise<InvoicePayment[]> {
    return this.links.findByInvoiceIds(organizationId, invoiceIds);
  }
}
