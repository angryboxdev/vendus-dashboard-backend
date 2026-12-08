import { SupabaseInvoiceLineRepository } from "../../adapters/out/supabase-invoice-line.repository.js";
import { InvoiceLine } from "../../domain/entities/invoice-line.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { OrganizationId } from "../../../../kernel/organization-id.js";

/** Falso mínimo do ScopedQuery: guarda as linhas inseridas e responde ao select das posições. */
function fakeDb(existing: { invoice_id: string; position: number | null }[]) {
  const inserted: Record<string, unknown>[] = [];
  const orders: string[] = [];
  const factory = (() => ({
    table: () => {
      const q = {
        select: () => q,
        in: () => Promise.resolve({ data: existing, error: null }),
        eq: () => q,
        order: (col: string) => {
          orders.push(col);
          return q;
        },
        then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r),
        insert: (rows: Record<string, unknown>[]) => {
          inserted.push(...rows);
          return Promise.resolve({ error: null });
        },
      };
      return q;
    },
  })) as unknown as ScopedQueryFactory;
  return { repo: new SupabaseInvoiceLineRepository(factory), inserted, orders };
}

const org = "org-1" as OrganizationId;
const line = (invoiceId: string, description: string) =>
  InvoiceLine.create({ invoiceId, description, quantity: 1, unitCostWithoutVat: 100, vatRate: 6, vatAmount: 6, totalWithVat: 106 });

describe("SupabaseInvoiceLineRepository — ordem das linhas", () => {
  it("guarda a ordem do documento numa fatura sem linhas (0, 1, 2…)", async () => {
    const { repo, inserted } = fakeDb([]);
    await repo.saveAll(org, [line("inv", "A"), line("inv", "B"), line("inv", "C")]);
    expect(inserted.map((r) => [r.description, r.position])).toEqual([["A", 0], ["B", 1], ["C", 2]]);
  });

  it("uma linha acrescentada vai para o fim", async () => {
    const { repo, inserted } = fakeDb([{ invoice_id: "inv", position: 0 }, { invoice_id: "inv", position: 1 }]);
    await repo.saveAll(org, [line("inv", "D")]);
    expect(inserted[0]!.position).toBe(2);
  });

  it("numa fatura antiga (linhas sem posição) a nova fica sem posição — o created_at põe-na no fim", async () => {
    const { repo, inserted } = fakeDb([{ invoice_id: "inv", position: null }]);
    await repo.saveAll(org, [line("inv", "D")]);
    expect(inserted[0]!.position).toBeNull();
  });

  it("lê pela posição, depois created_at e id", async () => {
    const { repo, orders } = fakeDb([]);
    await repo.findByInvoiceId(org, "inv");
    expect(orders).toEqual(["position", "created_at", "id"]);
  });
});

describe("SupabaseInvoiceLineRepository.findAll", () => {
  it("lê pela ordem do documento e por páginas (não corta no limite do PostgREST)", async () => {
    const orders: string[] = [];
    const ranges: Array<[number, number]> = [];
    const factory = (() => ({
      table: () => {
        const q = {
          select: () => q,
          order: (col: string) => (orders.push(col), q),
          range: (from: number, to: number) => {
            ranges.push([from, to]);
            const n = ranges.length === 1 ? 1000 : 3;
            const data = Array.from({ length: n }, (_, i) => ({ id: `l${from + i}`, invoice_id: "inv", description: "x", type: "other", quantity: 1, unit_cost_without_vat: 1, vat_rate: 0, vat_amount: 0, total_with_vat: 1, created_at: "2026-12-06T00:00:00Z" }));
            return Promise.resolve({ data, error: null });
          },
        };
        return q;
      },
    })) as unknown as ScopedQueryFactory;
    const all = await new SupabaseInvoiceLineRepository(factory).findAll(org);
    expect(all).toHaveLength(1003);
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(orders.slice(0, 3)).toEqual(["position", "created_at", "id"]);
  });
});
