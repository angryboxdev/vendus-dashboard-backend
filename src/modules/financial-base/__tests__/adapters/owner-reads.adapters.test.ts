import { describe, expect, it } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import {
  BankStatementsInvoicePaymentReadAdapter,
  OwnersSupplierInvoiceStatsAdapter,
  OwnersSupplierPlanningReadAdapter,
} from "../../adapters/out/owner-reads.adapters.js";
import type { SupplierStockReadPort } from "../../domain/ports/out/supplier-stock-read.port.js";
import type { SupplierInvoicesReadPort } from "../../../invoices/domain/ports/in/supplier-read.port.js";
import type { InvoicePaymentLinksPort } from "../../../bank-statements/domain/ports/in/supplier-statement-read.ports.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";

// Dados fictícios.
const org = mintOrganizationId("00000000-0000-4000-8000-000000000008");
const day = new Date("2026-10-05T00:00:00.000Z");

function invoicesPort(overrides: Partial<SupplierInvoicesReadPort> = {}): SupplierInvoicesReadPort {
  return {
    async summariesForSuppliers() { return []; },
    async listBySupplier() { return []; },
    async purchasedLines() { return []; },
    async planningInvoices() { return { invoices: [], lines: [] }; },
    ...overrides,
  };
}

function stockPort(calls: string[]): SupplierStockReadPort {
  return {
    async itemNames(_o, ids) { calls.push(`nomes:${ids.join(",")}`); return new Map([["item-1", "QUEIJO EXEMPLO"]]); },
    async purchasesForInvoices(_o, ids) {
      calls.push(`compras:${ids.join(",")}`);
      return [{ invoiceId: "inv-2", stockItemId: "item-1", itemName: "QUEIJO EXEMPLO", baseUnit: "g", unitCostPerBaseUnitCents: 0.5 }];
    },
  };
}

/** Só a tabela do próprio módulo (`cost_center_categories`) é lida diretamente. */
function categoriesQuery(tables: string[]): ScopedQueryFactory {
  return (() => ({
    table(name: string) {
      tables.push(name);
      return {
        select: () => ({ in: async () => ({ data: [{ id: "cat-1", name: "Ingredientes" }], error: null }) }),
      };
    },
  })) as unknown as ScopedQueryFactory;
}

describe("Ficha e extrato do fornecedor pelos donos (F6b-8)", () => {
  it("linhas compradas: vêm das Faturas e o nome do artigo vem do Stock (só ids existentes, sem repetidos)", async () => {
    const calls: string[] = [];
    const invoices = invoicesPort({
      async purchasedLines() {
        return [
          { invoiceDate: day, description: "QUEIJO 1KG", supplierItemCode: "A1", stockItemId: "item-1", unitCostWithoutVat: 5, totalWithVat: 6.15 },
          { invoiceDate: day, description: "QUEIJO 1KG", supplierItemCode: "A1", stockItemId: "item-1", unitCostWithoutVat: 5, totalWithVat: 6.15 },
          { invoiceDate: day, description: "PORTES", supplierItemCode: null, stockItemId: null, unitCostWithoutVat: 2, totalWithVat: 2.46 },
        ];
      },
    });
    const lines = await new OwnersSupplierInvoiceStatsAdapter(invoices, stockPort(calls)).listPurchasedLinesBySupplier(org, "sup-1");
    expect(lines.map((l) => l.stockItemName)).toEqual(["QUEIJO EXEMPLO", "QUEIJO EXEMPLO", null]);
    expect(calls).toEqual(["nomes:item-1"]);
  });

  it("sem linhas compradas não pergunta nada ao Stock", async () => {
    const calls: string[] = [];
    expect(await new OwnersSupplierInvoiceStatsAdapter(invoicesPort(), stockPort(calls)).listPurchasedLinesBySupplier(org, "sup-1")).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("planeamento: faturas e linhas das Faturas, subcategoria do próprio módulo, compras do Stock com a data da fatura", async () => {
    const calls: string[] = [];
    const tables: string[] = [];
    const invoices = invoicesPort({
      async planningInvoices() {
        return {
          invoices: [{ id: "inv-1", date: "2026-10-01", netCents: 10_000 }, { id: "inv-2", date: "2026-10-12", netCents: 5_000 }],
          lines: [{ categoryId: "cat-1", netCents: 8_000 }, { categoryId: null, netCents: 2_000 }],
        };
      },
    });
    const model = await new OwnersSupplierPlanningReadAdapter(categoriesQuery(tables), invoices, stockPort(calls)).read(org, "sup-1", "2026-01-01");
    expect(model.lines).toEqual([
      { categoryId: "cat-1", categoryName: "Ingredientes", netCents: 8_000 },
      { categoryId: null, categoryName: null, netCents: 2_000 },
    ]);
    expect(model.stockPurchases).toEqual([{ stockItemId: "item-1", itemName: "QUEIJO EXEMPLO", baseUnit: "g", date: "2026-10-12", unitCostPerBaseUnitCents: 0.5 }]);
    expect(calls).toEqual(["compras:inv-1,inv-2"]);
    expect(tables).toEqual(["cost_center_categories"]);
  });

  it("planeamento sem faturas: vazio, sem ler subcategorias nem Stock", async () => {
    const calls: string[] = [];
    const tables: string[] = [];
    const model = await new OwnersSupplierPlanningReadAdapter(categoriesQuery(tables), invoicesPort(), stockPort(calls)).read(org, "sup-1", "2026-01-01");
    expect(model).toEqual({ invoices: [], lines: [], stockPurchases: [] });
    expect(calls).toEqual([]);
    expect(tables).toEqual([]);
  });

  it("pagamentos do extrato do fornecedor chegam do bank-statements tal como ele os devolve", async () => {
    const asked: string[] = [];
    const links: InvoicePaymentLinksPort = {
      async findByInvoiceIds(o, ids) {
        asked.push(`${o}:${ids.join(",")}`);
        return [{ invoiceId: "inv-1", movementId: "mov-1", date: day, amount: -12.3 }];
      },
    };
    expect(await new BankStatementsInvoicePaymentReadAdapter(links).findByInvoiceIds(org, ["inv-1"])).toEqual([
      { invoiceId: "inv-1", movementId: "mov-1", date: day, amount: -12.3 },
    ]);
    expect(asked).toEqual([`${org}:inv-1`]);
  });
});
