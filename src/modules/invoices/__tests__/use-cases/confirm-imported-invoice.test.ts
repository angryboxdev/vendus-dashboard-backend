import { FakeCostCenterCategoryReader } from "../fakes/fake-cost-center-category-reader.js";
import { FakeInvoiceAllocationRepository } from "../fakes/fake-invoice-allocation-repository.js";
import { FakeStockRoutingPort } from "../fakes/fake-stock-routing.port.js";
import { FakeInvoiceAudit } from "../fakes/fake-invoice-audit.js";
import { FakeInvoiceAmountsWrite } from "../fakes/fake-invoice-amounts-write.js";
import { ConfirmImportedInvoiceUseCase } from "../../application/use-cases/confirm-imported-invoice.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvoiceLine } from "../../domain/entities/invoice-line.js";
import { DuplicateInvoiceError } from "../../domain/errors.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeInvoiceLineRepository } from "../fakes/fake-invoice-line-repository.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";
import { FakeSupplierCreatePort } from "../fakes/fake-supplier-create.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";

const ORG_ID = mintOrganizationId("org-test");

function makeDraftInvoice(overrides: Partial<Parameters<typeof Invoice.createFromImport>[0]> = {}): Invoice {
  return Invoice.createFromImport({
    supplierName: "Makro Portugal SA",
    supplierNifSnapshot: "500123456",
    invoiceNumber: "INV-2026-001",
    invoiceDate: new Date("2026-06-01"),
    dueDate: new Date("2026-07-01"),
    subtotalWithoutVat: 100000,
    totalVat: 23000,
    totalWithVat: 123000,
    source: "pdf_import",
    attachmentUrl: "https://storage.example.com/fatura.pdf",
    aiConfidence: 0.92,
    requiresReview: false,
    ...overrides,
  });
}

describe("ConfirmImportedInvoiceUseCase", () => {
  let invoiceRepo: FakeInvoiceRepository;
  let lineRepo: FakeInvoiceLineRepository;
  let payableWrite: FakePayableEntryWrite;
  let supplierCreate: FakeSupplierCreatePort;
  let supplierHint: FakeSupplierHintPort;
  let fiscal: FakeFiscalIdentityPort;
  let supplierLookup: FakeSupplierLookupPort;
  let useCase: ConfirmImportedInvoiceUseCase;

  beforeEach(() => {
    invoiceRepo = new FakeInvoiceRepository();
    lineRepo = new FakeInvoiceLineRepository();
    payableWrite = new FakePayableEntryWrite();
    supplierCreate = new FakeSupplierCreatePort();
    supplierHint = new FakeSupplierHintPort();
    fiscal = new FakeFiscalIdentityPort();
    supplierLookup = new FakeSupplierLookupPort();
    useCase = new ConfirmImportedInvoiceUseCase(invoiceRepo, lineRepo, payableWrite, supplierCreate, supplierHint, { notifyInvoiceFinalized: async () => {} }, fiscal, supplierLookup, new FakeInvoiceAmountsWrite(), new FakeInvoiceAudit(), new FakeStockRoutingPort(), new FakeCostCenterCategoryReader(), new FakeInvoiceAllocationRepository());
  });

  it("transitions draft_ai to pending", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    expect(result.status).toBe("pending");
    expect(result.requiresReview).toBe(false);
  });

  it("applies user corrections to the invoice fields", async () => {
    const draft = makeDraftInvoice({ invoiceNumber: "" });
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      invoiceNumber: "MKR-2026-0421",
      supplierId: "sup-1",
      costCenterGroupId: "grp-ops",
    });

    expect(result.invoiceNumber).toBe("MKR-2026-0421");
    expect(result.supplierId).toBe("sup-1");
    expect(result.costCenterGroupId).toBe("grp-ops");
  });

  it("creates payable entry when saveAsPayable is true and dueDate is set", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({ organizationId: ORG_ID, id: draft.id, saveAsPayable: true });

    expect(payableWrite.created).toHaveLength(1);
    expect(payableWrite.created[0].invoiceId).toBe(draft.id);
    expect(payableWrite.created[0].amount).toBe(123000);
  });

  it("does not create payable entry when saveAsPayable is false", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({ organizationId: ORG_ID, id: draft.id, saveAsPayable: false });

    expect(payableWrite.created).toHaveLength(0);
  });

  it("does not create payable entry when dueDate is missing", async () => {
    const draft = makeDraftInvoice({ dueDate: null });
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({ organizationId: ORG_ID, id: draft.id, saveAsPayable: true });

    expect(payableWrite.created).toHaveLength(0);
  });

  it("does not create payable entry for a credit note, even with saveAsPayable=true and dueDate set (PayableEntry.amount exige > 0)", async () => {
    const draft = makeDraftInvoice({ documentType: "credit_note" });
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({ organizationId: ORG_ID, id: draft.id, saveAsPayable: true });

    expect(result.documentType).toBe("credit_note");
    expect(result.totalWithVat).toBe(-123000);
    expect(payableWrite.created).toHaveLength(0);
  });

  it("saves optional lines provided during confirmation", async () => {
    const draft = makeDraftInvoice({ subtotalWithoutVat: 80000, totalVat: 4800, totalWithVat: 84800 });
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      lines: [
        {
          description: "Farinha T55 25kg",
          quantity: 10,
          unitCostWithoutVat: 8000,
          vatRate: 6,
          vatAmount: 480,
          totalWithVat: 8480,
        },
      ],
    });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, draft.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].description).toBe("Farinha T55 25kg");
  });

  it("throws InvoiceNotFoundError for unknown id", async () => {
    await expect(useCase.execute({ organizationId: ORG_ID, id: "unknown" })).rejects.toThrow("not found");
  });

  it("throws when trying to confirm an already confirmed (pending) invoice", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);
    await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    await expect(useCase.execute({ organizationId: ORG_ID, id: draft.id })).rejects.toThrow("Cannot confirm");
  });

  it("lança DuplicateInvoiceError ao confirmar quando já existe outra fatura com mesmo número e NIF", async () => {
    const existing = Invoice.createFromImport({
      supplierName: "Makro Portugal SA",
      supplierNifSnapshot: "500123456",
      invoiceNumber: "INV-2026-001",
      invoiceDate: new Date("2026-05-01"),
      dueDate: null,
      subtotalWithoutVat: 100000,
      totalVat: 23000,
      totalWithVat: 123000,
      source: "pdf_import",
      attachmentUrl: null,
      aiConfidence: 0.95,
      requiresReview: false,
    });
    await invoiceRepo.save(ORG_ID, existing);

    const draft = makeDraftInvoice({ invoiceNumber: "INV-2026-999" });
    await invoiceRepo.save(ORG_ID, draft);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: draft.id, invoiceNumber: "INV-2026-001", supplierNifSnapshot: "500123456" }),
    ).rejects.toThrow(DuplicateInvoiceError);
  });

  it("lança DuplicateInvoiceError ao confirmar por supplierId mesmo sem NIF extraído (regressão: bloqueio não disparava)", async () => {
    const existing = Invoice.createFromImport({
      supplierId: "sup-dream-plus",
      supplierName: "Dream Plus Comércio e Distribuição Produtos Alimentares Lda",
      supplierNifSnapshot: null,
      invoiceNumber: "55199",
      invoiceDate: new Date("2026-08-01"),
      dueDate: null,
      subtotalWithoutVat: 50000,
      totalVat: 11500,
      totalWithVat: 61500,
      source: "pdf_import",
      attachmentUrl: null,
      aiConfidence: 0.9,
      requiresReview: false,
    });
    await invoiceRepo.save(ORG_ID, existing);

    const draft = makeDraftInvoice({ supplierId: undefined, supplierNifSnapshot: null, invoiceNumber: "55199" });
    await invoiceRepo.save(ORG_ID, draft);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: draft.id, supplierId: "sup-dream-plus", invoiceNumber: "55199" }),
    ).rejects.toThrow(DuplicateInvoiceError);
  });

  it("não lança DuplicateInvoiceError ao confirmar a mesma fatura (excludeId correto)", async () => {
    const draft = makeDraftInvoice({ supplierNifSnapshot: "500123456" });
    await invoiceRepo.save(ORG_ID, draft);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: draft.id, supplierNifSnapshot: "500123456" }),
    ).resolves.toBeDefined();
  });

  // ── Feature: criar fornecedor novo ────────────────────────────────────────

  it("cria fornecedor novo quando newSupplier é fornecido e usa o ID retornado", async () => {
    const draft = makeDraftInvoice({ supplierId: undefined });
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      newSupplier: {
        name: "Novo Fornecedor Lda",
        nif: "999888777",
      },
    });

    expect(supplierCreate.created).toHaveLength(1);
    expect(supplierCreate.created[0].name).toBe("Novo Fornecedor Lda");
    expect(result.supplierId).toMatch(/^supplier-/);
  });

  it("newSupplier tem precedência sobre supplierId quando ambos são fornecidos", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      supplierId: "sup-existente",
      newSupplier: { name: "Novo Fornecedor Criado" },
    });

    expect(supplierCreate.created).toHaveLength(1);
    // O ID veio do fornecedor criado, não do supplierId
    expect(result.supplierId).toMatch(/^supplier-/);
    expect(result.supplierId).not.toBe("sup-existente");
  });

  it("confirmação recusada (duplicado) não cria o fornecedor novo — nunca deixa órfãos", async () => {
    const existing = Invoice.createFromImport({
      supplierName: "Fornecedor Novo Lda",
      supplierNifSnapshot: "999888777",
      invoiceNumber: "FT A/1",
      invoiceDate: new Date("2026-05-01"),
      dueDate: null,
      subtotalWithoutVat: 100000,
      totalVat: 23000,
      totalWithVat: 123000,
      source: "pdf_import",
      attachmentUrl: null,
      aiConfidence: 0.95,
      requiresReview: false,
    });
    await invoiceRepo.save(ORG_ID, existing);
    const draft = makeDraftInvoice({ supplierNifSnapshot: null, invoiceNumber: "FT A/1" });
    await invoiceRepo.save(ORG_ID, draft);

    const attempt = () =>
      useCase.execute({ organizationId: ORG_ID, id: draft.id, newSupplier: { name: "Fornecedor Novo Lda", nif: "999888777" } });
    await expect(attempt()).rejects.toThrow(DuplicateInvoiceError);
    await expect(attempt()).rejects.toThrow(DuplicateInvoiceError);

    expect(supplierCreate.created).toHaveLength(0);
  });

  it("um NIF = um fornecedor: newSupplier com NIF já existente usa o fornecedor existente", async () => {
    supplierLookup.seed([{ id: "sup-makro", name: "Makro", nif: "500123456", defaultCostCenterGroupId: null, defaultCostCenterCategoryId: null, defaultFinancialType: null }]);
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({ organizationId: ORG_ID, id: draft.id, newSupplier: { name: "Makro Portugal", nif: "500 123 456" } });

    expect(supplierCreate.created).toHaveLength(0);
    expect(result.supplierId).toBe("sup-makro");
  });

  // ── Feature: costCenterCategoryId ao nível da fatura ─────────────────────

  it("propaga costCenterCategoryId às linhas existentes ao confirmar", async () => {
    const draft = makeDraftInvoice({ subtotalWithoutVat: 1000, totalVat: 230, totalWithVat: 1230 });
    await invoiceRepo.save(ORG_ID, draft);

    // Pré-criar uma linha na fatura
    const line = InvoiceLine.create({
      invoiceId: draft.id,
      description: "Produto X",
      quantity: 1,
      unitCostWithoutVat: 1000,
      vatRate: 23,
      vatAmount: 230,
      totalWithVat: 1230,
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      costCenterCategoryId: "cat-cmv",
    });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, draft.id);
    expect(lines[0].costCenterCategoryId).toBe("cat-cmv");
  });

  it("não propaga CC às linhas quando costCenterCategoryId é null (linha mantém o seu)", async () => {
    const draft = makeDraftInvoice({ subtotalWithoutVat: 1000, totalVat: 230, totalWithVat: 1230 });
    await invoiceRepo.save(ORG_ID, draft);

    const line = InvoiceLine.create({
      invoiceId: draft.id,
      description: "Produto X",
      quantity: 1,
      unitCostWithoutVat: 1000,
      vatRate: 23,
      vatAmount: 230,
      totalWithVat: 1230,
      costCenterCategoryId: "cat-original",
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    // Confirm sem especificar costCenterCategoryId — não deve sobrescrever
    await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, draft.id);
    expect(lines[0].costCenterCategoryId).toBe("cat-original");
  });

  // ── Direct Debit ──────────────────────────────────────────────────────────

  it("confirma com isDirectDebit e directDebitDate — DTO inclui os campos", async () => {
    const draft = makeDraftInvoice({ dueDate: null });
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      isDirectDebit: true,
      directDebitDate: "2026-09-05",
    });

    expect(result.isDirectDebit).toBe(true);
    expect(result.directDebitDate).toBe("2026-09-05");
    expect(result.status).toBe("pending");
  });

  it("confirma sem isDirectDebit — DTO tem isDirectDebit=false por omissão", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    expect(result.isDirectDebit).toBe(false);
    expect(result.directDebitDate).toBeNull();
  });

  it("o DTO da fatura inclui costCenterCategoryId", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      costCenterCategoryId: "cat-pes",
    });

    expect(result.costCenterCategoryId).toBe("cat-pes");
  });

  // ── Feature: guardar hint após confirmação ────────────────────────────────

  it("guarda hint nome→fornecedor ao confirmar com supplierId", async () => {
    const draft = makeDraftInvoice({ supplierName: "Makro Portugal SA" });
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({ organizationId: ORG_ID, id: draft.id, supplierId: "sup-1" });

    // Nome normalizado (sem "SA", sem pontuação) deve estar guardado
    expect(supplierHint.saved.get("makro portugal")).toBe("sup-1");
  });

  it("guarda hint com ID do fornecedor recém-criado", async () => {
    const draft = makeDraftInvoice({ supplierId: undefined, supplierName: "Novo Fornecedor Lda" });
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      newSupplier: { name: "Novo Fornecedor Lda", nif: "123456789" },
    });

    const savedId = supplierHint.saved.get("novo fornecedor");
    expect(savedId).toMatch(/^supplier-/);
  });

  it("não guarda hint quando nenhum fornecedor é atribuído", async () => {
    const draft = makeDraftInvoice({ supplierId: undefined });
    await invoiceRepo.save(ORG_ID, draft);

    // Confirmar sem fornecer supplierId nem newSupplier
    await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    expect(supplierHint.saved.size).toBe(0);
  });

  // ── Feature: lineDetailMode automático ───────────────────────────────────

  it("define lineDetailMode como 'detailed' quando são fornecidas linhas na confirmação", async () => {
    const draft = makeDraftInvoice({ subtotalWithoutVat: 80000, totalVat: 4800, totalWithVat: 84800 });
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      lines: [
        {
          description: "Farinha T55",
          quantity: 10,
          unitCostWithoutVat: 8000,
          vatRate: 6,
          vatAmount: 480,
          totalWithVat: 8480,
        },
      ],
    });

    expect(result.lineDetailMode).toBe("detailed");
  });

  it("mantém lineDetailMode 'simple' quando não são fornecidas linhas", async () => {
    const draft = makeDraftInvoice();
    await invoiceRepo.save(ORG_ID, draft);

    const result = await useCase.execute({ organizationId: ORG_ID, id: draft.id });

    expect(result.lineDetailMode).toBe("simple");
  });

  it("persiste lineDetailMode 'detailed' no repositório quando há linhas", async () => {
    const draft = makeDraftInvoice({ subtotalWithoutVat: 5000, totalVat: 1150, totalWithVat: 6150 });
    await invoiceRepo.save(ORG_ID, draft);

    await useCase.execute({
      organizationId: ORG_ID,
      id: draft.id,
      lines: [
        {
          description: "Produto",
          quantity: 1,
          unitCostWithoutVat: 5000,
          vatRate: 23,
          vatAmount: 1150,
          totalWithVat: 6150,
        },
      ],
    });

    const saved = await invoiceRepo.findById(ORG_ID, draft.id);
    expect(saved?.lineDetailMode).toBe("detailed");
  });
});
