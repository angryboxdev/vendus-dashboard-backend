import { ImportInvoiceUseCase, type SmartReadingDeps } from "../../application/use-cases/import-invoice.use-case.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeDocumentStoragePort } from "../fakes/fake-document-storage.port.js";
import { FakeAiExtractionPort } from "../fakes/fake-ai-extraction.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { AiReadingFailedError, NotAFiscalInvoiceError } from "../../domain/errors.js";
import type { SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import { fictitiousAtQr } from "../fixtures/synthetic-qr.js";

const ORG = mintOrganizationId("org-test");
const OWN_NIF = "999999990"; // fictício
const AT = fictitiousAtQr(); // emitente 599999993, FS, 52,45 €

function setup(opts: { qrs?: string[] | Error; suppliers?: SupplierSummary[]; qrFirst?: boolean; linesNeeded?: boolean }) {
  const ai = new FakeAiExtractionPort();
  // A IA lê o nome e as linhas, mas engana-se no total e no número (o QR manda).
  ai.setResult({ supplierName: "Supermercado Exemplo", supplierNif: "599999993", invoiceNumber: "72618", totalWithVat: 5200, subtotalWithoutVat: 4400, vatAmount: 800, confidence: 0.9, lines: [] });
  const lookup = new FakeSupplierLookupPort();
  lookup.seed(opts.suppliers ?? []);
  const identity = new FakeOrganizationIdentityRead();
  identity.seedNif(OWN_NIF);
  const repo = new FakeInvoiceRepository();
  const storage = new FakeDocumentStoragePort();
  const imageReads: string[] = [];
  const smart: SmartReadingDeps = {
    pdf: { read: async () => { throw new Error("uma fotografia não vai ao leitor de PDF"); }, readBarcode: async () => ({ status: "absent" }), extractLogo: async () => null },
    layouts: [],
    readingWrite: { save: async () => undefined },
    classifyLines: null,
    ...(opts.linesNeeded !== undefined && { linesNeeded: async () => opts.linesNeeded! }),
    imageQr: {
      read: async (_b, mime) => {
        imageReads.push(mime);
        if (opts.qrs instanceof Error) throw opts.qrs;
        return opts.qrs ?? [];
      },
    },
  };
  const useCase = new ImportInvoiceUseCase(repo, storage, ai, lookup, new FakeSupplierHintPort(), identity, new FakeFiscalIdentityPort(), smart);
  const run = () => useCase.execute({ organizationId: ORG, fileBuffer: Buffer.from(`foto-${Math.random()}`), filename: "talao.jpg", mimeType: "image/jpeg", ...(opts.qrFirst && { qrFirst: true }) } as Parameters<ImportInvoiceUseCase["execute"]>[0]);
  return { ai, repo, storage, run, imageReads };
}

describe("fotografia de uma fatura/talão com o QR da AT (2026-12-13)", () => {
  it("fornecedor novo: valores e número pelo QR (certificados); a IA só dá o nome", async () => {
    const s = setup({ qrs: [AT] });
    const r = await s.run();
    expect(s.imageReads).toEqual(["image/jpeg"]);
    expect(s.ai.extractCalls).toBe(1);
    expect(r.invoice.totalWithVat).toBe(5245);
    expect(r.invoice.invoiceNumber).toBe("FS 70030142026001/072618");
    expect(r.invoice.supplierName).toBe("Supermercado Exemplo");
  });

  it("fornecedor conhecido (fila): lida só pelo QR, sem IA", async () => {
    const known: SupplierSummary = { id: "sup-1", name: "Supermercado Exemplo", nif: "599999993", defaultCostCenterGroupId: null, defaultCostCenterCategoryId: null, defaultFinancialType: null };
    const s = setup({ qrs: [AT], suppliers: [known], qrFirst: true, linesNeeded: false });
    const r = await s.run();
    expect(s.ai.extractCalls).toBe(0);
    expect(r.invoice.totalWithVat).toBe(5245);
  });

  it("QR de promoção antes do da AT: escolhe o da AT", async () => {
    const s = setup({ qrs: ["https://promo.example.invalid/x", AT] });
    expect((await s.run()).invoice.totalWithVat).toBe(5245);
  });

  it("a IA falha: entra pelo QR na mesma (nunca vazio)", async () => {
    const s = setup({ qrs: [AT] });
    s.ai.failWith(new AiReadingFailedError("auth"));
    const r = await s.run();
    expect(r.invoice.totalWithVat).toBe(5245);
    expect(JSON.stringify(r)).toContain("read_by_qr_ai_failed");
  });

  it("sem QR legível: lida pela IA, com o aviso de que nada foi certificado", async () => {
    const s = setup({ qrs: [] });
    const r = await s.run();
    expect(s.ai.extractCalls).toBe(1);
    expect(JSON.stringify(r)).toContain("photo_without_qr");
  });

  it("o leitor de QR rebenta: segue pela IA (não perde a fatura)", async () => {
    const s = setup({ qrs: new Error("wasm sem memória") });
    const r = await s.run();
    expect(s.ai.extractCalls).toBe(1);
    expect(r.invoice.totalWithVat).toBe(5200);
  });

  it("QR de um documento que não é fatura (pró-forma) → recusado antes de gravar", async () => {
    const s = setup({ qrs: [fictitiousAtQr({ D: "PF", G: "PF 1/1" })] });
    await expect(s.run()).rejects.toBeInstanceOf(NotAFiscalInvoiceError);
    expect(s.storage.storedFiles).toHaveLength(0);
  });
});
