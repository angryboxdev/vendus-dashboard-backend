import { ImportInvoiceUseCase, type SmartReadingDeps } from "../../application/use-cases/import-invoice.use-case.js";
import { MissingFiscalQrError } from "../../domain/errors.js";
import type { PdfContent } from "../../domain/entities/invoice-reading.js";
import type { SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import { MakroLayout } from "../../domain/services/reading/makro-layout.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeAiExtractionPort } from "../fakes/fake-ai-extraction.port.js";
import { FakeDocumentStoragePort } from "../fakes/fake-document-storage.port.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";

// Dados fictícios: fatura de um fornecedor nacional com QR da AT, a uma taxa (23%).
const ORG = mintOrganizationId("org-test");
const OWN_NIF = "999999990";
const QR = `A:599999993*B:${OWN_NIF}*C:PT*D:FT*E:N*F:20261120*G:FT 2026/77*H:ABCD-77*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:ab12*R:999`;
const WITH_QR: PdfContent = { pages: [], qrCodes: [{ page: 1, text: QR }] };
const NO_QR: PdfContent = { pages: [], qrCodes: [] };
const KNOWN: SupplierSummary = { id: "sup-1", name: "Telecom Exemplo", nif: "599999993", defaultCostCenterGroupId: null, defaultCostCenterCategoryId: "cat-tel", defaultFinancialType: null };

function setup(opts: { content: PdfContent; suppliers?: SupplierSummary[]; linesNeeded?: boolean; pending?: string[] }) {
  const ai = new FakeAiExtractionPort();
  ai.setResult({ supplierName: "Telecom Exemplo", supplierNif: "599999993", totalWithVat: 12300, confidence: 0.9, lines: [{ description: "Mensalidade", quantity: 1, unitPriceWithoutVat: 10000, vatRate: 23, vatAmount: 2300, totalWithoutVat: 10000, totalWithVat: 12300 }] });
  let aiCalls = 0;
  const realExtract = ai.extract.bind(ai);
  ai.extract = async (b, m) => {
    aiCalls += 1;
    return realExtract(b, m);
  };
  const lookup = new FakeSupplierLookupPort();
  lookup.seed(opts.suppliers ?? [KNOWN]);
  const hints = new FakeSupplierHintPort();
  hints.seedSuppliers(opts.suppliers ?? [KNOWN]);
  const identity = new FakeOrganizationIdentityRead();
  identity.seedNif(OWN_NIF);
  const sources: string[] = [];
  const smart: SmartReadingDeps = {
    pdf: { read: async () => opts.content, readBarcode: async () => ({ status: "absent" }), extractLogo: async () => null },
    layouts: [new MakroLayout()],
    readingWrite: { save: async (_o, _id, d) => void sources.push(d.source) },
    classifyLines: null,
    linesNeeded: async () => opts.linesNeeded ?? false,
    ...(opts.pending && {
      linesPending: { mark: async (_o, id) => void opts.pending!.push(id), clear: async () => undefined, listPending: async () => [] },
    }),
  };
  const uc = new ImportInvoiceUseCase(new FakeInvoiceRepository(), new FakeDocumentStoragePort(), ai, lookup, hints, identity, new FakeFiscalIdentityPort(), smart);
  const run = (extra: { qrFirst?: boolean; allowAiWithoutQr?: boolean } = {}) => uc.execute({ organizationId: ORG, fileBuffer: Buffer.from(`pdf-${Math.random()}`), filename: "f.pdf", mimeType: "application/pdf", ...extra });
  return { run, aiCalls: () => aiCalls, sources };
}

describe("«O QR da AT manda» (decisão de 2026-12-05)", () => {
  it("QR válido + fornecedor conhecido + linhas não fazem falta → lida só pelo QR, sem IA", async () => {
    const s = setup({ content: WITH_QR });
    const r = await s.run({ qrFirst: true });
    expect(s.aiCalls()).toBe(0);
    expect(r.invoice).toMatchObject({ supplierName: "Telecom Exemplo", invoiceNumber: "FT 2026/77", totalWithVat: 12300, totalVat: 2300 });
    expect(r.extractedLines).toHaveLength(1);
    expect(r.extractedLines[0]).toMatchObject({ totalWithoutVat: 10000, vatRate: 23 });
    expect(r.reading).toMatchObject({ source: "deterministic", aiCalls: 0 });
    expect(s.sources).toEqual(["deterministic"]);
  });

  it("fornecedor do Stock (linhas fazem falta) ou fornecedor novo → a IA lê as linhas, como antes", async () => {
    const stock = setup({ content: WITH_QR, linesNeeded: true });
    await stock.run({ qrFirst: true });
    expect(stock.aiCalls()).toBe(1);
    const unknown = setup({ content: WITH_QR, suppliers: [] });
    await unknown.run({ qrFirst: true });
    expect(unknown.aiCalls()).toBe(1);
  });

  it("PDF sem QR → recusado sem IA; «É fatura — ler com IA» passa por cima", async () => {
    const s = setup({ content: NO_QR });
    await expect(s.run({ qrFirst: true })).rejects.toBeInstanceOf(MissingFiscalQrError);
    expect(s.aiCalls()).toBe(0);
    await s.run({ qrFirst: true, allowAiWithoutQr: true });
    expect(s.aiCalls()).toBe(1);
  });

  it("sem qrFirst (importação manual de sempre) nada muda: sem QR lê pela IA", async () => {
    const s = setup({ content: NO_QR });
    await s.run();
    expect(s.aiCalls()).toBe(1);
  });
});

describe("«O QR da AT manda»: falhar a ler o PDF", () => {
  it("não recusa como «sem QR» nem vai à IA — falha para tentar mais tarde", async () => {
    const ai = new FakeAiExtractionPort();
    let aiCalls = 0;
    ai.extract = async () => {
      aiCalls += 1;
      throw new Error("não devia");
    };
    const lookup = new FakeSupplierLookupPort();
    const identity = new FakeOrganizationIdentityRead();
    const smart: SmartReadingDeps = {
      pdf: { read: async () => { throw new Error("processo de leitura sem memória"); }, readBarcode: async () => ({ status: "absent" }), extractLogo: async () => null },
      layouts: [],
      readingWrite: { save: async () => undefined },
      classifyLines: null,
    };
    const uc = new ImportInvoiceUseCase(new FakeInvoiceRepository(), new FakeDocumentStoragePort(), ai, lookup, new FakeSupplierHintPort(), identity, new FakeFiscalIdentityPort(), smart);
    const run = uc.execute({ organizationId: ORG, fileBuffer: Buffer.from("x"), filename: "f.pdf", mimeType: "application/pdf", qrFirst: true });
    await expect(run).rejects.toThrow("Não foi possível ler o PDF");
    await expect(run).rejects.not.toBeInstanceOf(MissingFiscalQrError);
    expect(aiCalls).toBe(0);
  });
});

describe("«Linhas por ler» em segundo plano (2026-12-06)", () => {
  it("linhas fazem falta + fornecedor conhecido → entra já pelo QR (sem IA) e fica marcada para ler depois", async () => {
    const pending: string[] = [];
    const s = setup({ content: WITH_QR, linesNeeded: true, pending });
    const r = await s.run({ qrFirst: true });
    expect(s.aiCalls()).toBe(0);
    expect(r.linesPending).toBe(true);
    expect(pending).toEqual([r.invoice.id]);
    expect(r.invoice).toMatchObject({ invoiceNumber: "FT 2026/77", totalWithVat: 12300 });
  });

  it("linhas não fazem falta → só QR, sem marca", async () => {
    const pending: string[] = [];
    const s = setup({ content: WITH_QR, linesNeeded: false, pending });
    const r = await s.run({ qrFirst: true });
    expect(r.linesPending).toBeUndefined();
    expect(pending).toEqual([]);
  });

  it("fornecedor novo → a IA lê na hora (para aprender o fornecedor), sem marca", async () => {
    const pending: string[] = [];
    const s = setup({ content: WITH_QR, suppliers: [], pending });
    await s.run({ qrFirst: true });
    expect(s.aiCalls()).toBe(1);
    expect(pending).toEqual([]);
  });

  it("documento com várias faturas fiscais (ex.: águas) → não fica marcado (a leitura depois só conhece o 1.º QR)", async () => {
    const QR2 = `A:599999993*B:${OWN_NIF}*C:PT*D:FT*E:N*F:20261120*G:FT 2026/78*H:ABCD-78*I1:PT*I7:10.00*I8:2.30*N:2.30*O:12.30*Q:cd34*R:999`;
    const pending: string[] = [];
    const s = setup({ content: { pages: [], qrCodes: [{ page: 1, text: QR }, { page: 2, text: QR2 }] }, linesNeeded: true, pending });
    const r = await s.run({ qrFirst: true });
    expect(s.aiCalls()).toBe(0);
    expect(r.linesPending).toBeUndefined();
    expect(pending).toEqual([]);
  });
});
