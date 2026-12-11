import { FakeCostCenterCategoryReader } from "../fakes/fake-cost-center-category-reader.js";
import { FakeInvoiceAllocationRepository } from "../fakes/fake-invoice-allocation-repository.js";
import { FakeInvoiceAudit } from "../fakes/fake-invoice-audit.js";
import { UpdateInvoiceUseCase } from "../../application/use-cases/update-invoice.use-case.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeInvoiceLineRepository } from "../fakes/fake-invoice-line-repository.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";
import { FakeInvoiceReconciliationCleanup } from "../fakes/fake-invoice-reconciliation-cleanup.js";
import { FakeInvoiceStockReviewStatusRead } from "../fakes/fake-invoice-stock-review-status-read.js";
import { FakeInvoiceStockReviewDraftDelete } from "../fakes/fake-invoice-stock-review-draft-delete.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvoiceLine } from "../../domain/entities/invoice-line.js";
import {
  InvoiceNotFoundError,
  DuplicateInvoiceError,
  InvoiceLinesLockedByAppliedStockReviewError,
  StockReviewRemovalConfirmationRequiredError,
} from "../../domain/errors.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";

const ORG_ID = mintOrganizationId("org-test");

const makeInvoice = () =>
  Invoice.create({
    supplierName: "Makro",
    invoiceNumber: "MKR-001",
    invoiceDate: new Date("2026-06-01"),
    subtotalWithoutVat: 100000,
    totalVat: 23000,
    totalWithVat: 123000,
  });

describe("UpdateInvoiceUseCase", () => {
  let repo: FakeInvoiceRepository;
  let lineRepo: FakeInvoiceLineRepository;
  let payableWrite: FakePayableEntryWrite;
  let reconciliationCleanup: FakeInvoiceReconciliationCleanup;
  let stockReviewStatusRead: FakeInvoiceStockReviewStatusRead;
  let stockReviewDraftDelete: FakeInvoiceStockReviewDraftDelete;
  let fiscal: FakeFiscalIdentityPort;
  let useCase: UpdateInvoiceUseCase;

  beforeEach(() => {
    repo = new FakeInvoiceRepository();
    lineRepo = new FakeInvoiceLineRepository();
    payableWrite = new FakePayableEntryWrite();
    reconciliationCleanup = new FakeInvoiceReconciliationCleanup();
    stockReviewStatusRead = new FakeInvoiceStockReviewStatusRead();
    stockReviewDraftDelete = new FakeInvoiceStockReviewDraftDelete();
    fiscal = new FakeFiscalIdentityPort();
    useCase = new UpdateInvoiceUseCase(repo, lineRepo, payableWrite, reconciliationCleanup, stockReviewStatusRead, stockReviewDraftDelete, fiscal, new FakeSupplierLookupPort(), new FakeInvoiceAudit(), new FakeInvoiceAllocationRepository());
  });

  it("actualiza o nome do fornecedor", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, supplierName: "EDP" });
    expect(dto.supplierName).toBe("EDP");
  });

  it("actualiza número e data de fatura", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      invoiceNumber: "MKR-002",
      invoiceDate: "2026-07-01",
    });
    expect(dto.invoiceNumber).toBe("MKR-002");
    expect(dto.invoiceDate).toBe("2026-07-01");
  });

  it("actualiza valores monetários", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      subtotalWithoutVat: 200000,
      totalVat: 46000,
      totalWithVat: 246000,
    });
    expect(dto.subtotalWithoutVat).toBe(200000);
    expect(dto.totalVat).toBe(46000);
    expect(dto.totalWithVat).toBe(246000);
  });

  it("persiste a alteração no repositório", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, supplierName: "NOS" });

    const saved = await repo.findById(ORG_ID, inv.id);
    expect(saved!.supplierName).toBe("NOS");
  });

  it("actualiza supplierNifSnapshot", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, supplierNifSnapshot: "500123456" });
    expect(dto.supplierNifSnapshot).toBe("500123456");
  });

  it("actualiza costCenterGroupId e financialType", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      costCenterGroupId: "grp-ops",
      financialType: "fixed_opex",
    });
    expect(dto.costCenterGroupId).toBe("grp-ops");
    expect(dto.financialType).toBe("fixed_opex");
  });

  it("actualiza flags financeiras (affectsDre, affectsCashflow, affectsProfitability)", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      affectsDre: false,
      affectsCashflow: false,
      affectsProfitability: false,
    });
    expect(dto.affectsDre).toBe(false);
    expect(dto.affectsCashflow).toBe(false);
    expect(dto.affectsProfitability).toBe(false);
  });

  it("lança InvoiceNotFoundError para id inexistente", async () => {
    await expect(
      useCase.execute({ organizationId: ORG_ID, id: "nao-existe", supplierName: "X" }),
    ).rejects.toThrow(InvoiceNotFoundError);
  });

  // ── Feature: costCenterCategoryId e propagação às linhas ─────────────────

  it("actualiza costCenterCategoryId na fatura", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, costCenterCategoryId: "cat-cmv" });
    expect(dto.costCenterCategoryId).toBe("cat-cmv");
  });

  it("propaga costCenterCategoryId às linhas existentes quando o campo é enviado", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const line = InvoiceLine.create({
      invoiceId: inv.id,
      description: "Produto A",
      quantity: 1,
      unitCostWithoutVat: 5000,
      vatRate: 23,
      vatAmount: 1150,
      totalWithVat: 6150,
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, costCenterCategoryId: "cat-pes" });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, inv.id);
    expect(lines[0].costCenterCategoryId).toBe("cat-pes");
  });

  it("propaga null às linhas quando costCenterCategoryId é explicitamente null", async () => {
    const inv = Invoice.create({
      supplierName: "Makro",
      invoiceNumber: "MKR-001",
      invoiceDate: new Date("2026-06-01"),
      subtotalWithoutVat: 100000,
      totalVat: 23000,
      totalWithVat: 123000,
      costCenterCategoryId: "cat-original",
    });
    await repo.save(ORG_ID, inv);

    const line = InvoiceLine.create({
      invoiceId: inv.id,
      description: "Produto A",
      quantity: 1,
      unitCostWithoutVat: 5000,
      vatRate: 23,
      vatAmount: 1150,
      totalWithVat: 6150,
      costCenterCategoryId: "cat-original",
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, costCenterCategoryId: null });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, inv.id);
    expect(lines[0].costCenterCategoryId).toBeNull();
  });

  it("«Por artigo»: o null da fatura não apaga a categoria de cada linha (FT 61707)", async () => {
    const inv = Invoice.create({
      supplierName: "Dream Plus",
      invoiceNumber: "FT 1/1",
      invoiceDate: new Date("2026-09-28"),
      subtotalWithoutVat: 21939,
      totalVat: 1970,
      totalWithVat: 23909,
    }).setLineDetailMode("detailed");
    await repo.save(ORG_ID, inv);
    const line = InvoiceLine.create({
      invoiceId: inv.id, description: "Q. Cheddar Ralado kg", quantity: 7, unitCostWithoutVat: 820, vatRate: 6, vatAmount: 327, totalWithVat: 5780, costCenterCategoryId: "cat-ingredientes",
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, costCenterCategoryId: null });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, inv.id);
    expect(lines[0].costCenterCategoryId).toBe("cat-ingredientes");
  });

  // ── Direct Debit ──────────────────────────────────────────────────────────

  it("actualiza isDirectDebit e directDebitDate", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      isDirectDebit: true,
      directDebitDate: "2026-09-01",
    });
    expect(dto.isDirectDebit).toBe(true);
    expect(dto.directDebitDate).toBe("2026-09-01");
  });

  it("limpa directDebitDate quando enviado como null", async () => {
    const inv = Invoice.create({
      supplierName: "EDP",
      invoiceNumber: "EDP-001",
      invoiceDate: new Date("2026-06-01"),
      subtotalWithoutVat: 85000,
      totalVat: 5100,
      totalWithVat: 90100,
      isDirectDebit: true,
      directDebitDate: new Date("2026-08-01"),
    });
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, isDirectDebit: false, directDebitDate: null });
    expect(dto.isDirectDebit).toBe(false);
    expect(dto.directDebitDate).toBeNull();
  });

  it("não propaga CC quando costCenterCategoryId não é enviado no comando", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const line = InvoiceLine.create({
      invoiceId: inv.id,
      description: "Produto B",
      quantity: 1,
      unitCostWithoutVat: 5000,
      vatRate: 23,
      vatAmount: 1150,
      totalWithVat: 6150,
      costCenterCategoryId: "cat-original",
    });
    await lineRepo.saveAll(ORG_ID, [line]);

    // Atualizar outros campos, sem enviar costCenterCategoryId
    await useCase.execute({ organizationId: ORG_ID, id: inv.id, supplierName: "NOS" });

    const lines = await lineRepo.findByInvoiceId(ORG_ID, inv.id);
    expect(lines[0].costCenterCategoryId).toBe("cat-original");
  });

  // ── Feature: validação de duplicado ao alterar o número ──────────────────

  it("lança DuplicateInvoiceError quando o novo número já existe para o mesmo NIF", async () => {
    // Invoice.create não aceita supplierNifSnapshot → usar createFromImport
    const baseProps = {
      supplierName: "Makro",
      supplierNifSnapshot: "500123456",
      dueDate: null,
      subtotalWithoutVat: 50000,
      totalVat: 11500,
      totalWithVat: 61500,
      source: "pdf_import" as const,
      attachmentUrl: null,
      aiConfidence: 0.9,
      requiresReview: false,
    };
    const existing = Invoice.createFromImport({ ...baseProps, invoiceNumber: "MKR-999", invoiceDate: new Date("2026-05-01") });
    const inv = Invoice.createFromImport({ ...baseProps, invoiceNumber: "MKR-001", invoiceDate: new Date("2026-06-01") });
    await repo.save(ORG_ID, existing);
    await repo.save(ORG_ID, inv);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-999" }),
    ).rejects.toThrow(DuplicateInvoiceError);
  });

  it("lança DuplicateInvoiceError quando o novo número já existe para o mesmo supplierId (sem NIF)", async () => {
    const existing = Invoice.create({
      supplierName: "Makro",
      supplierId: "sup-1",
      invoiceNumber: "MKR-999",
      invoiceDate: new Date("2026-05-01"),
      subtotalWithoutVat: 50000,
      totalVat: 11500,
      totalWithVat: 61500,
    });
    const inv = Invoice.create({
      supplierName: "Makro",
      supplierId: "sup-1",
      invoiceNumber: "MKR-001",
      invoiceDate: new Date("2026-06-01"),
      subtotalWithoutVat: 100000,
      totalVat: 23000,
      totalWithVat: 123000,
    });
    await repo.save(ORG_ID, existing);
    await repo.save(ORG_ID, inv);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-999" }),
    ).rejects.toThrow(DuplicateInvoiceError);
  });

  it("não lança erro de duplicado quando o número é o mesmo (sem alteração)", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await expect(
      useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-001", supplierName: "Makro PT" }),
    ).resolves.toBeDefined();
  });

  // ── Feature: propagação de renumber ──────────────────────────────────────

  it("propaga novo número ao payable quando o invoiceNumber muda", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-002" });

    expect(payableWrite.renumbered).toHaveLength(1);
    expect(payableWrite.renumbered[0].invoiceId).toBe(inv.id);
    // O use case passa o novo número directamente; o adapter Supabase adiciona o prefixo "Fatura"
    expect(payableWrite.renumbered[0].newInvoiceNumber).toBe("MKR-002");
  });

  it("propaga novo label aos links de reconciliação quando o invoiceNumber muda", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-002" });

    expect(reconciliationCleanup.renumbered).toHaveLength(1);
    expect(reconciliationCleanup.renumbered[0].invoiceId).toBe(inv.id);
    expect(reconciliationCleanup.renumbered[0].newLabel).toContain("MKR-002");
  });

  it("não propaga renumber quando invoiceNumber não é enviado no comando", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, supplierName: "NOS" });

    expect(payableWrite.renumbered).toHaveLength(0);
    expect(reconciliationCleanup.renumbered).toHaveLength(0);
  });

  it("não propaga renumber quando o número enviado é igual ao actual", async () => {
    const inv = makeInvoice(); // invoiceNumber = "MKR-001"
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, invoiceNumber: "MKR-001" });

    expect(payableWrite.renumbered).toHaveLength(0);
    expect(reconciliationCleanup.renumbered).toHaveLength(0);
  });

  // ── Bug corrigido: stockReviewOverride/stockReviewOverrideReason ignorados ──

  it("persiste stockReviewOverride e stockReviewOverrideReason quando enviados (regressão)", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({
      organizationId: ORG_ID,
      id: inv.id,
      stockReviewOverride: "force_skip",
      stockReviewOverrideReason: "Consumo imediato, não entra em stock",
    });

    expect(dto.stockReviewOverride).toBe("force_skip");
    expect(dto.stockReviewOverrideReason).toBe("Consumo imediato, não entra em stock");

    const saved = await repo.findById(ORG_ID, inv.id);
    expect(saved!.stockReviewOverride).toBe("force_skip");
    expect(saved!.stockReviewOverrideReason).toBe("Consumo imediato, não entra em stock");
  });

  // ── Guard: mudar stockReviewOverride contra uma revisão de stock associada ──

  describe("guarda contra revisão de stock ao mudar stockReviewOverride", () => {
    it("prossegue sem pedir nada quando não há revisão associada", async () => {
      const inv = makeInvoice();
      await repo.save(ORG_ID, inv);

      const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, stockReviewOverride: "force_skip" });
      expect(dto.stockReviewOverride).toBe("force_skip");
      expect(stockReviewDraftDelete.calls).toHaveLength(0);
    });

    it("lança StockReviewRemovalConfirmationRequiredError quando há revisão pendente, outra mudança e não há confirmação", async () => {
      const inv = makeInvoice();
      await repo.save(ORG_ID, inv);
      stockReviewStatusRead.seed(inv.id, { reviewId: "rev-1", status: "pending" });

      await expect(
        useCase.execute({ organizationId: ORG_ID, id: inv.id, stockReviewOverride: "force_create" }),
      ).rejects.toThrow(StockReviewRemovalConfirmationRequiredError);
      expect(stockReviewDraftDelete.calls).toHaveLength(0);
    });

    it("«Não entra no stock» é a própria confirmação: retira a revisão pendente sem perguntar (fatura NOS)", async () => {
      const inv = makeInvoice();
      await repo.save(ORG_ID, inv);
      stockReviewStatusRead.seed(inv.id, { reviewId: "rev-1", status: "pending" });

      const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, stockReviewOverride: "force_skip", stockReviewOverrideReason: "Decidido na revisão." });
      expect(dto.stockReviewOverride).toBe("force_skip");
      expect(stockReviewDraftDelete.calls.map((c) => c.invoiceId)).toEqual([inv.id]);
    });

    it("com confirmação, apaga o rascunho e prossegue quando a revisão ainda não foi aplicada", async () => {
      const inv = makeInvoice();
      await repo.save(ORG_ID, inv);
      stockReviewStatusRead.seed(inv.id, { reviewId: "rev-1", status: "in_review" });

      const dto = await useCase.execute({
        organizationId: ORG_ID,
        id: inv.id,
        stockReviewOverride: "force_skip",
        confirmRemoveStockReview: true,
      });

      expect(dto.stockReviewOverride).toBe("force_skip");
      expect(stockReviewDraftDelete.calls).toHaveLength(1);
      expect(stockReviewDraftDelete.calls[0]?.invoiceId).toBe(inv.id);
    });

    it("bloqueia sempre com InvoiceLinesLockedByAppliedStockReviewError quando a revisão já foi aplicada, mesmo com confirmação", async () => {
      const inv = makeInvoice();
      await repo.save(ORG_ID, inv);
      stockReviewStatusRead.seed(inv.id, { reviewId: "rev-1", status: "applied" });

      await expect(
        useCase.execute({
          organizationId: ORG_ID,
          id: inv.id,
          stockReviewOverride: "force_skip",
          confirmRemoveStockReview: true,
        }),
      ).rejects.toThrow(InvoiceLinesLockedByAppliedStockReviewError);
      expect(stockReviewDraftDelete.calls).toHaveLength(0);
    });

    it("não verifica a revisão quando stockReviewOverride não muda", async () => {
      const inv = makeInvoice(); // stockReviewOverride default = "auto"
      await repo.save(ORG_ID, inv);
      stockReviewStatusRead.seed(inv.id, { reviewId: "rev-1", status: "applied" });

      await expect(
        useCase.execute({ organizationId: ORG_ID, id: inv.id, stockReviewOverride: "auto", supplierName: "NOS" }),
      ).resolves.toBeDefined();
    });
  });
});
