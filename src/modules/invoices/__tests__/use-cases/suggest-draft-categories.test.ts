import { SuggestDraftCategoriesUseCase } from "../../application/use-cases/suggest-draft-categories.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvoiceLine } from "../../domain/entities/invoice-line.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";

const ORG = mintOrganizationId("org-test");

function draft(status = "draft_ai") {
  const base = Invoice.create({ supplierName: "Makro", invoiceNumber: "FAC 1", invoiceDate: new Date("2026-10-22"), subtotalWithoutVat: 1_000, totalVat: 60, totalWithVat: 1_060 });
  return Invoice.reconstitute({ ...(base as unknown as { toProps(): object })["toProps"](), status, supplierId: "sup-makro" } as never);
}
const line = (invoiceId: string, description: string, categoryId: string | null = null) => {
  const l = InvoiceLine.create({ invoiceId, description, quantity: 1, unitCostWithoutVat: 100, vatRate: 6, vatAmount: 6, totalWithVat: 106 });
  return categoryId ? l.classify({ costCenterCategoryId: categoryId }) : l;
};

async function setup(status: string, lines: (id: string) => InvoiceLine[], answer: (descs: Array<{ description: string; kind: string }>) => Array<{ index: number; categoryId: string | null; conflict?: true }>) {
  const repo = new FakeInvoiceRepository();
  const inv = draft(status);
  await repo.save(ORG, inv);
  const stored = lines(inv.id);
  const updated: InvoiceLine[] = [];
  const asked: Array<{ description: string; kind: string }> = [];
  const uc = new SuggestDraftCategoriesUseCase(
    repo,
    { findByInvoiceId: async () => stored, updateLine: async (_o, l) => void updated.push(l) },
    { findById: async (_o, id) => ({ id, name: "Makro", nif: null, defaultCostCenterGroupId: null, defaultCostCenterCategoryId: null, defaultFinancialType: null }) },
    {
      suggest: async (_o, supplier, extraction) => {
        expect(supplier?.id).toBe("sup-makro");
        const descs = (extraction.lines as Array<{ description: string; meta: { kind: string } }>).map((l) => ({ description: l.description, kind: l.meta.kind }));
        asked.push(...descs);
        return answer(descs).map((a) => ({ source: "history_description", evidence: "", ...a })) as never;
      },
    },
  );
  return { uc, inv, stored, updated, asked };
}

describe("Sugerir categorias num rascunho (2026-12-06)", () => {
  it("preenche só as linhas sem categoria; as escolhidas, as em conflito e as sem descrição ficam", async () => {
    const s = await setup(
      "draft_ai",
      (id) => [line(id, "ARO MANTEIGA"), line(id, "COCA COLA", "cat-escolhida"), line(id, "DEPOSITO 6 X 0.10 EUR"), line(id, "")],
      (descs) => descs.map((d, index) => (d.description === "DEPOSITO 6 X 0.10 EUR" ? { index, categoryId: null, conflict: true as const } : { index, categoryId: "cat-ingredientes" })),
    );
    const r = await s.uc.execute(ORG, s.inv.id);
    expect(s.asked.map((a) => a.description)).toEqual(["ARO MANTEIGA", "DEPOSITO 6 X 0.10 EUR"]);
    expect(r.suggestions).toEqual([{ lineId: s.stored[0]!.id, categoryId: "cat-ingredientes", source: "history_description" }]);
    expect(s.updated.map((l) => [l.description, l.costCenterCategoryId])).toEqual([["ARO MANTEIGA", "cat-ingredientes"]]);
  });

  it("depósitos, cauções e vasilhame reconhecidos pela descrição (sem apanhar palavras parecidas)", async () => {
    const s = await setup("draft_ai", (id) => [line(id, "DEPOSITO 28 X 0.10 EUR"), line(id, "Caução garrafas"), line(id, "TARAMOSALATA 200G")], () => []);
    await s.uc.execute(ORG, s.inv.id);
    expect(s.asked.map((a) => a.kind)).toEqual(["deposit", "deposit", "product"]);
  });

  it("fatura já confirmada → não mexe", async () => {
    const s = await setup("pending", (id) => [line(id, "ARO MANTEIGA")], () => [{ index: 0, categoryId: "cat-x" }]);
    expect((await s.uc.execute(ORG, s.inv.id)).suggestions).toEqual([]);
    expect(s.updated).toEqual([]);
  });
});
