import { ImportInvoiceUseCase, type SmartReadingDeps } from "../../application/use-cases/import-invoice.use-case.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeDocumentStoragePort } from "../fakes/fake-document-storage.port.js";
import { FakeAiExtractionPort } from "../fakes/fake-ai-extraction.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { AiReadingFailedError, NothingReadError, ProtectedPdfError } from "../../domain/errors.js";
import type { PdfContent } from "../../domain/entities/invoice-reading.js";

const ORG = mintOrganizationId("org-test");
const OWN_NIF = "999999990"; // fictício
// Talão fictício: emitente desconhecido, IVA a 6% e 23%.
const QR = `A:599999993*B:${OWN_NIF}*C:PT*D:FS*E:N*F:20261213*G:FS 1/100*H:ABCD1234-100*I1:PT*I3:10.28*I4:0.62*I7:33.54*I8:7.71*L:0.30*N:8.33*O:52.45*Q:ab12*R:999`;

function setup(opts: { qr: boolean; mimeType?: string; unreadable?: boolean }) {
  const ai = new FakeAiExtractionPort();
  const repo = new FakeInvoiceRepository();
  const storage = new FakeDocumentStoragePort();
  const identity = new FakeOrganizationIdentityRead();
  identity.seedNif(OWN_NIF);
  const content: PdfContent = { pages: [], qrCodes: opts.qr ? [{ page: 1, text: QR }] : [] };
  const smart: SmartReadingDeps = {
    pdf: { read: async () => (opts.unreadable ? null : content), readBarcode: async () => ({ status: "absent" }), extractLogo: async () => null },
    layouts: [],
    readingWrite: { save: async () => undefined },
    classifyLines: null,
  };
  const useCase = new ImportInvoiceUseCase(repo, storage, ai, new FakeSupplierLookupPort(), new FakeSupplierHintPort(), identity, new FakeFiscalIdentityPort(), smart);
  const run = (bytes?: Buffer) => useCase.execute({ organizationId: ORG, fileBuffer: bytes ?? Buffer.from(`ficheiro-${Math.random()}`), filename: "talao.pdf", mimeType: opts.mimeType ?? "application/pdf" });
  return { ai, repo, storage, run };
}

describe("importação quando a IA falha (2026-12-13: nunca um rascunho vazio)", () => {
  it("sem QR: pára com o motivo exato, não grava a fatura e apaga o ficheiro guardado", async () => {
    const { ai, repo, storage, run } = setup({ qr: false, mimeType: "image/jpeg" });
    ai.failWith(new AiReadingFailedError("auth"));
    await expect(run()).rejects.toThrow("recusou a chave de acesso");
    expect(await repo.findAll(ORG)).toHaveLength(0);
    expect(storage.deletedUrls).toHaveLength(1);
  });

  it("com o QR da AT: entra pelo QR (valores certificados), com o motivo da falha nas notas", async () => {
    const { ai, repo, run } = setup({ qr: true });
    ai.failWith(new AiReadingFailedError("quota"));
    const r = await run();
    expect(r.invoice.totalWithVat).toBe(5245);
    expect(r.invoice.invoiceNumber).toBe("FS 1/100");
    const notes = JSON.stringify(r);
    expect(notes).toContain("read_by_qr_ai_failed");
    expect(notes).toContain("não tem crédito");
    expect(await repo.findAll(ORG)).toHaveLength(1);
  });

  it("um erro que não é da IA não é engolido, mesmo com QR", async () => {
    const { ai, run, storage } = setup({ qr: true });
    ai.failWith(new Error("disco cheio"));
    await expect(run()).rejects.toThrow("disco cheio");
    expect(storage.deletedUrls).toHaveLength(1);
  });

  it("a IA responde sem nada de uma fatura (ex.: fotografia sem documento): recusada, nada gravado", async () => {
    const { ai, repo, storage, run } = setup({ qr: false, mimeType: "image/png" });
    ai.setResult({ supplierName: null, supplierNif: null, invoiceNumber: null, subtotalWithoutVat: null, vatAmount: null, totalWithVat: null, confidence: 0, lines: [] });
    await expect(run()).rejects.toBeInstanceOf(NothingReadError);
    expect(await repo.findAll(ORG)).toHaveLength(0);
    expect(storage.deletedUrls).toHaveLength(1);
  });

  it("PDF com palavra-passe: mensagem exata, nada gravado, sem IA", async () => {
    const { ai, repo, storage, run } = setup({ qr: false, unreadable: true });
    await expect(run(Buffer.from("%PDF-1.7\n1 0 obj <</Filter/Standard>> trailer <</Encrypt 1 0 R>>"))).rejects.toBeInstanceOf(ProtectedPdfError);
    expect(ai.extractCalls).toBe(0);
    expect(storage.storedFiles).toHaveLength(0);
    expect(await repo.findAll(ORG)).toHaveLength(0);
  });

  it("PDF que não abre e não tem cifra: segue como antes (pela IA)", async () => {
    const { ai, run } = setup({ qr: false, unreadable: true });
    await run(Buffer.from("%PDF-1.7 estragado"));
    expect(ai.extractCalls).toBe(1);
  });
});
