import { ImportInvoiceUseCase, type SmartReadingDeps } from "../../application/use-cases/import-invoice.use-case.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeDocumentStoragePort } from "../fakes/fake-document-storage.port.js";
import { FakeAiExtractionPort } from "../fakes/fake-ai-extraction.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { OwnCompanyDocumentError } from "../../domain/errors.js";
import { fictitiousAtQr } from "../fixtures/synthetic-qr.js";

/**
 * Bateria adversarial da importação de fotografias (F2, 2026-12-13): quem testa a aplicação tenta
 * fazê-la errar. Todos os dados são fictícios.
 */
const ORG = mintOrganizationId("org-test");
const OWN_NIF = "501234560"; // fictício (dígito de controlo válido)

function setup(qrs: string[]) {
  const ai = new FakeAiExtractionPort();
  ai.setResult({ supplierName: "Supermercado Exemplo", supplierNif: "599999993", invoiceNumber: "72618", totalWithVat: 5245, subtotalWithoutVat: 4382, vatAmount: 833, issueDate: new Date("2026-12-13"), confidence: 0.9, lines: [] });
  const identity = new FakeOrganizationIdentityRead();
  identity.seedNif(OWN_NIF);
  const repo = new FakeInvoiceRepository();
  const storage = new FakeDocumentStoragePort();
  const fiscal = new FakeFiscalIdentityPort();
  const smart: SmartReadingDeps = {
    pdf: { read: async () => null, readBarcode: async () => ({ status: "absent" }), extractLogo: async () => null },
    layouts: [],
    readingWrite: { save: async () => undefined },
    classifyLines: null,
    imageQr: { read: async () => qrs },
  };
  const useCase = new ImportInvoiceUseCase(repo, storage, ai, new FakeSupplierLookupPort(), new FakeSupplierHintPort(), identity, fiscal, smart);
  const run = () => useCase.execute({ organizationId: ORG, fileBuffer: Buffer.from(`foto-${Math.random()}`), filename: "talao.jpg", mimeType: "image/jpeg" });
  return { ai, repo, storage, fiscal, run };
}
const codes = (r: { reading?: { issues: { code: string }[] } }) => (r.reading?.issues ?? []).map((i) => i.code);

describe("fotografias que tentam enganar a leitura", () => {
  it("talão da própria empresa (venda): recusado antes de gravar e sem chamar a IA", async () => {
    const s = setup([fictitiousAtQr({ A: OWN_NIF, B: "999999990" })]);
    await expect(s.run()).rejects.toBeInstanceOf(OwnCompanyDocumentError);
    expect(s.storage.storedFiles).toHaveLength(0);
    expect(s.ai.extractCalls).toBe(0);
  });

  it("fatura passada a consumidor final: entra, com o aviso do IVA", async () => {
    const r = await setup([fictitiousAtQr({ B: "999999990" })]).run();
    expect(codes(r)).toContain("buyer_final_consumer");
  });

  it("fatura passada a outro NIF (talão pessoal ou de outra empresa): entra, com o aviso", async () => {
    const r = await setup([fictitiousAtQr({ B: "123456789" })]).run();
    expect(codes(r)).toContain("buyer_other_nif");
    expect(JSON.stringify(r.reading?.issues)).toContain("123456789");
  });

  it("passada à empresa: sem avisos de NIF", async () => {
    const r = await setup([fictitiousAtQr({ B: OWN_NIF })]).run();
    expect(codes(r).filter((c) => c.startsWith("buyer_"))).toEqual([]);
  });

  it("QR adulterado (total não bate com as bases e o IVA): nada certificado, lida pela IA, com o motivo", async () => {
    const s = setup([fictitiousAtQr({ B: OWN_NIF, O: "99.99" })]);
    const r = await s.run();
    expect(s.ai.extractCalls).toBe(1);
    expect(codes(r)).toContain("photo_qr_invalid");
    expect(codes(r)).not.toContain("photo_without_qr");
    expect(r.invoice.totalWithVat).toBe(5245); // o da IA, a confirmar — nunca o 99,99 do QR adulterado
  });

  it("QR sem campos obrigatórios: tratado como inválido (não certifica)", async () => {
    const r = await setup([fictitiousAtQr({ B: OWN_NIF, G: "", H: "" })]).run();
    expect(codes(r)).toContain("photo_qr_invalid");
  });

  it("data de emissão no futuro: entra com o aviso", async () => {
    const r = await setup([fictitiousAtQr({ B: OWN_NIF, F: "20991231" })]).run();
    expect(codes(r)).toContain("issue_date_future");
  });

  it("nota de crédito fotografada: fica como nota de crédito", async () => {
    const r = await setup([fictitiousAtQr({ B: OWN_NIF, D: "NC", G: "NC 1/5" })]).run();
    expect(r.invoice.documentType).toBe("credit_note");
  });

  it("segunda fotografia do mesmo talão: a identidade fiscal recebe o ATCUD do QR (é ela que trava o duplicado)", async () => {
    const s = setup([fictitiousAtQr({ B: OWN_NIF })]);
    await s.run();
    s.fiscal.nextCheck = { kind: "existing_finance", existingInvoiceId: (await s.repo.findAll(ORG))[0]!.id, identityId: "fid-1" } as never;
    const second = await s.run();
    expect(s.fiscal.checks.map((c) => c.atcud)).toEqual(["J6JK9CSN-072618", "J6JK9CSN-072618"]);
    expect(second.reused).toBe("same_fiscal_identity");
    expect(await s.repo.findAll(ORG)).toHaveLength(1);
  });
});
