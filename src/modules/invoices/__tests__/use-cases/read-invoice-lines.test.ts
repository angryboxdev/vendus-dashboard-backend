import { ReadInvoiceLinesUseCase, ReadPendingLinesUseCase } from "../../application/use-cases/read-invoice-lines.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { AiBudgetExceededError, AiReadingFailedError, CannotReadLinesError } from "../../domain/errors.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeAiExtractionPort } from "../fakes/fake-ai-extraction.port.js";
import { FakeDocumentStoragePort } from "../fakes/fake-document-storage.port.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";

const ORG = mintOrganizationId("org-test");
const URL_PDF = "https://storage.exemplo/object/public/invoice-documents/org/f.pdf";

function draft(status: string, attachmentUrl: string | null = URL_PDF) {
  const base = Invoice.create({ supplierName: "Telecom Exemplo", invoiceNumber: "FT 1", invoiceDate: new Date("2026-11-20"), subtotalWithoutVat: 10_000, totalVat: 2_300, totalWithVat: 12_300 });
  return Invoice.reconstitute({ ...(base as unknown as { toProps(): object })["toProps"](), status, attachmentUrl } as never);
}

function setup(inv: Invoice) {
  const repo = new FakeInvoiceRepository();
  void repo.save(ORG, inv);
  const storage = new FakeDocumentStoragePort();
  storage.contents.set(URL_PDF, Buffer.from("%PDF"));
  const ai = new FakeAiExtractionPort();
  ai.setResult({ supplierName: "Telecom Exemplo", totalWithVat: 12_300, confidence: 0.9, lines: [{ description: "Mensalidade", quantity: 1, unitPriceWithoutVat: 10_000, vatRate: 23, vatAmount: 2_300, totalWithoutVat: 10_000, totalWithVat: 12_300 }] });
  const saved: unknown[] = [];
  const uc = new ReadInvoiceLinesUseCase(repo, storage, ai, { execute: async (c: unknown) => void saved.push(c) } as never);
  return { uc, saved };
}

describe("«Ler linhas» (decisão A, 2026-12-05)", () => {
  it("num rascunho: a IA lê o ficheiro guardado e as linhas ficam no rascunho («Por artigo»)", async () => {
    const inv = draft("draft_ai");
    const { uc, saved } = setup(inv);
    const r = await uc.execute(ORG, inv.id, "ana@exemplo.pt");
    expect(r.linesRead).toBe(1);
    expect(saved[0]).toMatchObject({ id: inv.id, financialMode: "by_item", actor: "ana@exemplo.pt", lines: [{ description: "Mensalidade", quantity: 1, unitCostWithoutVat: 10_000, vatRate: 23 }] });
  });

  it("só em rascunhos com ficheiro", async () => {
    await expect(setup(draft("pending")).uc.execute(ORG, draft("pending").id, "x")).rejects.toBeInstanceOf(Error);
    const confirmed = draft("pending");
    await expect(setup(confirmed).uc.execute(ORG, confirmed.id, "x")).rejects.toBeInstanceOf(CannotReadLinesError);
    const noFile = draft("draft_ai", null);
    await expect(setup(noFile).uc.execute(ORG, noFile.id, "x")).rejects.toBeInstanceOf(CannotReadLinesError);
  });
});

describe("«Ler linhas» primeiro pelo modelo do fornecedor (2026-12-05)", () => {
  it("PDF reconhecido pelo modelo (ex.: Makro) → linhas do modelo, sem IA", async () => {
    const { syntheticMakro } = await import("../domain/reading/synthetic-makro.js");
    const { MakroLayout } = await import("../../domain/services/reading/makro-layout.js");
    const inv = draft("draft_ai");
    const repo = new FakeInvoiceRepository();
    await repo.save(ORG, inv);
    const storage = new FakeDocumentStoragePort();
    storage.contents.set(URL_PDF, Buffer.from("%PDF"));
    const ai = new FakeAiExtractionPort();
    let aiCalls = 0;
    ai.extract = async () => {
      aiCalls += 1;
      throw new Error("não devia chamar a IA");
    };
    const saved: Array<{ lines: unknown[] }> = [];
    const pdf = { read: async () => syntheticMakro(), readBarcode: async () => ({ status: "absent" as const }), extractLogo: async () => null };
    const uc = new ReadInvoiceLinesUseCase(repo, storage, ai, { execute: async (c: { lines: unknown[] }) => void saved.push(c) } as never, null, { pdf, layouts: [new MakroLayout()] });
    const r = await uc.execute(ORG, inv.id, "x");
    expect(aiCalls).toBe(0);
    expect(r.linesRead).toBeGreaterThan(1);
    expect(saved[0]!.lines.length).toBe(r.linesRead);
  });
});

describe("«Ler linhas» sugere a categoria como a importação (2026-12-06)", () => {
  it("cada linha lida leva a categoria sugerida, a origem e os dados de leitura", async () => {
    const { syntheticMakro } = await import("../domain/reading/synthetic-makro.js");
    const { MakroLayout } = await import("../../domain/services/reading/makro-layout.js");
    const inv = Invoice.reconstitute({ ...(draft("draft_ai") as unknown as { toProps(): object })["toProps"](), supplierId: "sup-makro" } as never);
    const repo = new FakeInvoiceRepository();
    await repo.save(ORG, inv);
    const storage = new FakeDocumentStoragePort();
    storage.contents.set(URL_PDF, Buffer.from("%PDF"));
    const saved: Array<{ lines: Array<{ costCenterCategoryId: string | null; reading: { order: number; classificationSource: string | null } | null }> }> = [];
    const pdf = { read: async () => syntheticMakro(), readBarcode: async () => ({ status: "absent" as const }), extractLogo: async () => null };
    const seen: Array<{ supplierId: string | null; lines: number }> = [];
    const suggester = {
      suggest: async (_org: unknown, supplier: { id: string } | null, extraction: { lines: unknown[] }) => {
        seen.push({ supplierId: supplier?.id ?? null, lines: extraction.lines.length });
        return extraction.lines.map((_, index) => ({ index, categoryId: index === 0 ? "cat-ingredientes" : null, source: index === 0 ? "history" : null, evidence: "teste", conflict: false }));
      },
    };
    const suppliers = { findById: async (_o: unknown, id: string) => ({ id, name: "Makro", nif: null, defaultCostCenterGroupId: null, defaultCostCenterCategoryId: null, defaultFinancialType: null }) };
    const uc = new ReadInvoiceLinesUseCase(repo, storage, new FakeAiExtractionPort(), { execute: async (c: never) => void saved.push(c) } as never, null, { pdf, layouts: [new MakroLayout()] }, { suggester: suggester as never, suppliers });
    await uc.execute(ORG, inv.id, "x");
    expect(seen[0]).toMatchObject({ supplierId: "sup-makro" });
    const lines = saved[0]!.lines;
    expect(lines[0]!.costCenterCategoryId).toBe("cat-ingredientes");
    expect(lines[0]!.reading).toMatchObject({ order: 0, classificationSource: "history" });
    expect(lines[1]!.costCenterCategoryId).toBeNull();
    expect(lines.map((l) => l.reading!.order)).toEqual(lines.map((_, i) => i));
  });
});

describe("ReadPendingLinesUseCase — linhas por ler em segundo plano (2026-12-06)", () => {
  function pendingSetup(descriptions: string[], read: () => Promise<unknown>) {
    const cleared: string[] = [];
    const reads: string[] = [];
    const uc = new ReadPendingLinesUseCase(
      { mark: async () => undefined, clear: async (_o, id) => void cleared.push(id), listPending: async () => [] },
      { findByInvoiceId: async () => descriptions.map((description) => ({ description })) as never },
      { execute: async (_o, id) => (reads.push(id), read()) as never },
    );
    return { uc, cleared, reads };
  }

  it("linhas ainda do QR → lê e tira a marca", async () => {
    const s = pendingSetup(["Base 23% (QR fiscal)", "Base 6% (QR fiscal)"], async () => ({}));
    expect(await s.uc.execute(ORG, "inv", )).toBe("read");
    expect(s.reads).toEqual(["inv"]);
    expect(s.cleared).toEqual(["inv"]);
  });

  it("o utilizador já mexeu nas linhas → não lê, tira a marca", async () => {
    const s = pendingSetup(["Base 23% (QR fiscal)", "Linha escrita à mão"], async () => ({}));
    expect(await s.uc.execute(ORG, "inv")).toBe("skipped");
    expect(s.reads).toEqual([]);
    expect(s.cleared).toEqual(["inv"]);
  });

  it("orçamento da IA esgotado → fica para depois (marca mantém-se)", async () => {
    const s = pendingSetup(["Base 23% (QR fiscal)"], async () => {
      throw new AiBudgetExceededError(300);
    });
    expect(await s.uc.execute(ORG, "inv")).toBe("later");
    expect(s.cleared).toEqual([]);
  });

  it.each(["rate_limit", "timeout"] as const)("IA com falha passageira (%s) → fica para depois", async (reason) => {
    const s = pendingSetup(["Base 23% (QR fiscal)"], async () => {
      throw new AiReadingFailedError(reason);
    });
    expect(await s.uc.execute(ORG, "inv")).toBe("later");
    expect(s.cleared).toEqual([]);
  });

  it("IA sem chave válida → uma só tentativa (não insiste em cada ronda)", async () => {
    const s = pendingSetup(["Base 23% (QR fiscal)"], async () => {
      throw new AiReadingFailedError("auth");
    });
    expect(await s.uc.execute(ORG, "inv")).toBe("failed");
    expect(s.cleared).toEqual(["inv"]);
  });

  it("outra falha → uma só tentativa (tira a marca; fica «Ler linhas» à mão)", async () => {
    const s = pendingSetup(["Base 23% (QR fiscal)"], async () => {
      throw new Error("IA em baixo");
    });
    expect(await s.uc.execute(ORG, "inv")).toBe("failed");
    expect(s.cleared).toEqual(["inv"]);
  });
});
