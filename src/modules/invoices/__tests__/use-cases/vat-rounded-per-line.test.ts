import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ConfirmImportedInvoiceUseCase } from "../../application/use-cases/confirm-imported-invoice.use-case.js";
import { SaveInvoiceDraftUseCase } from "../../application/use-cases/save-invoice-draft.use-case.js";
import { extractedToLineCommand, persistExtractedDraft } from "../../application/use-cases/shared-extracted-draft.js";
import { Invoice } from "../../domain/entities/invoice.js";
import type { AiExtractedLineDTO, InvoiceImportResultDTO } from "../../domain/ports/in/invoice.ports.js";
import { computeInvoiceAmounts } from "../../domain/services/invoice-amounts.service.js";
import { FakeCostCenterCategoryReader } from "../fakes/fake-cost-center-category-reader.js";
import { FakeFiscalIdentityPort } from "../fakes/fake-fiscal-identity.port.js";
import { FakeInvoiceAllocationRepository } from "../fakes/fake-invoice-allocation-repository.js";
import { FakeInvoiceAmountsWrite } from "../fakes/fake-invoice-amounts-write.js";
import { FakeInvoiceAudit } from "../fakes/fake-invoice-audit.js";
import { FakeInvoiceLineRepository } from "../fakes/fake-invoice-line-repository.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";
import { FakeStockRoutingPort } from "../fakes/fake-stock-routing.port.js";
import { FakeSupplierCreatePort } from "../fakes/fake-supplier-create.port.js";
import { FakeSupplierHintPort } from "../fakes/fake-supplier-hint.port.js";
import { FakeSupplierLookupPort } from "../fakes/fake-supplier-lookup.port.js";

/**
 * Documento de pagamento das águas (fictício, com a estrutura real): água + saneamento a 6% e
 * resíduos não sujeitos, duas faturas fiscais lançadas como uma só. O emitente arredonda o IVA LINHA
 * A LINHA: 2,40 € (por taxa daria 2,39 €). Total 64,92 €.
 */
const ORG = mintOrganizationId("org-test");
const read = (description: string, quantityText: string, unitPriceText: string, netCents: number, vatRate: number): AiExtractedLineDTO => ({
  description,
  quantity: Number(quantityText.replace(",", ".")),
  unitPriceWithoutVat: Math.round(Number(unitPriceText.replace(",", ".")) * 100),
  vatRate,
  vatAmount: null,
  totalWithoutVat: netCents,
  totalWithVat: null,
  quantityText,
  unitPriceText,
  grossWithoutDiscount: netCents,
  discountPct: null,
  discountAmount: null,
});
const LINES = [
  read("1 Esc. Consumo Água >= 0 M3 em 30 dias", "9,0000", "1,924800", 1732, 6),
  read("B0R-Tar. Disponibilidade", "29", "0,136700", 396, 6),
  read("1 Esc. Saneamento >= 0 M3 em 30 dias", "9,0000", "1,799000", 1619, 6),
  read("B0S-Disp Saneamento", "29", "0,066500", 193, 6),
  read("Taxa Recursos Hídricos Água", "9", "0,039200", 35, 6),
  read("Taxa Rec Hídricos Saneamento", "9", "0,011200", 10, 6),
  read("1 Esc. EA1 - Resíduos Sólidos >= 0 em 30 dias", "9,0000", "0,697600", 628, 0),
  read("EB5 - Tarif. Dispon. Residuos", "29", "0,551100", 1598, 0),
  read("EA9 - Tx Gestão Resíduos", "9", "0,045200", 41, 0),
];
const VAT_SUMMARY = [
  { rate: 0, baseCents: 2267, vatCents: 0 },
  { rate: 6, baseCents: 3985, vatCents: 240 },
];

function setup() {
  const invoiceRepo = new FakeInvoiceRepository();
  const lineRepo = new FakeInvoiceLineRepository();
  const amountsWrite = new FakeInvoiceAmountsWrite();
  const save = new SaveInvoiceDraftUseCase(invoiceRepo, lineRepo, amountsWrite, new FakeCostCenterCategoryReader(), new FakeInvoiceAllocationRepository(), new FakeInvoiceAudit());
  const confirm = new ConfirmImportedInvoiceUseCase(invoiceRepo, lineRepo, new FakePayableEntryWrite(), new FakeSupplierCreatePort(), new FakeSupplierHintPort(), { notifyInvoiceFinalized: async () => {} }, new FakeFiscalIdentityPort(), new FakeSupplierLookupPort(), amountsWrite, new FakeInvoiceAudit(), new FakeStockRoutingPort(), new FakeCostCenterCategoryReader(), new FakeInvoiceAllocationRepository());
  return { invoiceRepo, lineRepo, amountsWrite, save, confirm };
}

async function importedDraft(s: ReturnType<typeof setup>) {
  const inv = Invoice.createFromImport({
    supplierName: "Águas Teste",
    supplierNifSnapshot: "503504564",
    invoiceNumber: "FT 96000001",
    invoiceDate: new Date("2026-11-16"),
    dueDate: new Date("2026-12-02"),
    subtotalWithoutVat: 6252,
    totalVat: 240,
    totalWithVat: 6492,
    source: "pdf_import",
    attachmentUrl: null,
    aiConfidence: 1,
    requiresReview: true,
  });
  await s.invoiceRepo.save(ORG, inv);
  const result = { invoice: { id: inv.id }, extractedLines: LINES, extractedAmounts: { globalDiscountPct: null, globalDiscountAmount: null, footerDiscountAmount: null, vatSummary: VAT_SUMMARY } };
  await persistExtractedDraft(s.save, ORG, result as unknown as InvoiceImportResultDTO, "teste");
  return inv.id;
}

/** O que o novo ecrã de Faturas reenvia: só cêntimos (sem os textos do documento). */
const asNewScreen = (lines: { description: string; quantity: number; unitCostWithoutVat: number; vatRate: number; totalWithVat: number; costCenterCategoryId: string | null }[]) =>
  lines.map((l) => ({
    description: l.description,
    quantity: l.quantity,
    unitCostWithoutVat: l.unitCostWithoutVat,
    vatRate: l.vatRate,
    vatAmount: l.totalWithVat - Math.round(l.quantity * l.unitCostWithoutVat),
    totalWithVat: l.totalWithVat,
    costCenterCategoryId: l.costCenterCategoryId,
  }));

describe("IVA arredondado linha a linha pelo emitente (faturas das águas)", () => {
  test("motor: o IVA de cada linha arredondado explica o cêntimo → reconcilia sem ajuste, IVA 2,40 €", () => {
    const lines = LINES.map((l, i) => ({ id: `l${i}`, quantity: l.quantity!, quantityText: l.quantityText, unitCostWithoutVat: l.unitPriceWithoutVat!, unitPriceText: l.unitPriceText, grossCentsPrinted: l.grossWithoutDiscount, vatRate: l.vatRate }));
    const r = computeInvoiceAmounts({ totalWithVat: 6492, vatSummary: VAT_SUMMARY }, lines);
    expect(r.netCents).toBe(6252);
    expect(r.vatRoundedPerLine).toBe(true);
    expect(r.vatCents).toBe(240);
    expect(r.roundingAdjustmentCents).toBe(0);
    expect(r.canFinalize).toBe(true);
    expect([...r.lineVatCents.values()].reduce((a, b) => a + b, 0)).toBe(240);
    expect(r.lineVatCents.get("l0")).toBe(104); // 17,32 × 6% = 1,0392
  });

  test("motor: uma diferença que o arredondamento por linha NÃO explica continua a bloquear", () => {
    const lines = LINES.map((l, i) => ({ id: `l${i}`, quantity: l.quantity!, quantityText: l.quantityText, unitCostWithoutVat: l.unitPriceWithoutVat!, unitPriceText: l.unitPriceText, vatRate: l.vatRate }));
    const r = computeInvoiceAmounts({ totalWithVat: 6494 }, lines);
    expect(r.vatRoundedPerLine).toBe(false);
    expect(r.canFinalize).toBe(false);
  });

  test("linha lida só com a base (sem IVA): o rascunho grava-a COM IVA", () => {
    const cmd = extractedToLineCommand(LINES[0]!);
    expect(cmd.vatAmount).toBe(104);
    expect(cmd.totalWithVat).toBe(1836);
  });

  test("rascunho importado: linhas com IVA somam o total do documento (64,92 €), IVA 2,40 €", async () => {
    const s = setup();
    const id = await importedDraft(s);
    const lines = await s.lineRepo.findByInvoiceId(ORG, id);
    expect(lines.reduce((a, l) => a + l.totalWithVat, 0)).toBe(6492);
    const inv = await s.invoiceRepo.findById(ORG, id);
    expect(inv!.totalVat).toBe(240);
    expect(s.amountsWrite.saved.get(id)!.differenceCents).toBe(0);
  });

  test("confirmar no novo ecrã (linhas só com cêntimos): herda os textos do documento e lança 64,92 €", async () => {
    const s = setup();
    const id = await importedDraft(s);
    const stored = await s.lineRepo.findByInvoiceId(ORG, id);
    const r = await s.confirm.execute({ organizationId: ORG, id, lines: asNewScreen(stored), saveAsPayable: false });
    expect(r.totalWithVat).toBe(6492);
    expect(r.subtotalWithoutVat).toBe(6252);
    expect(r.totalVat).toBe(240);
    const after = await s.lineRepo.findByInvoiceId(ORG, id);
    expect(after.reduce((a, l) => a + l.totalWithVat, 0)).toBe(6492);
  });

  test("o ecrã manda o preço recalculado a partir do total: reconhece a linha pelo total e herda os textos", async () => {
    const s = setup();
    const id = await importedDraft(s);
    const stored = await s.lineRepo.findByInvoiceId(ORG, id);
    const lines = asNewScreen(stored).map((l) => ({ ...l, unitCostWithoutVat: l.unitCostWithoutVat + 1 }));
    const r = await s.confirm.execute({ organizationId: ORG, id, lines, saveAsPayable: false });
    expect(r.totalWithVat).toBe(6492);
    expect(r.totalVat).toBe(240);
  });

  test("mês sem consumo («0,0000 m3», gravada com quantidade 1): o novo ecrã confirma na mesma ao cêntimo", async () => {
    const s = setup();
    const inv = Invoice.createFromImport({ supplierName: "Águas Teste", supplierNifSnapshot: "503504564", invoiceNumber: "FT 96000002", invoiceDate: new Date("2026-09-16"), dueDate: null, subtotalWithoutVat: 1358, totalVat: 22, totalWithVat: 1380, source: "pdf_import", attachmentUrl: null, aiConfidence: 1, requiresReview: true });
    await s.invoiceRepo.save(ORG, inv);
    const zeroLines = [
      { ...read("1 Esc. Consumo Água >= 0 M3 em 30 dias", "0,0000", "1,924800", 0, 6), quantity: 0 },
      read("B0R-Tar. Disponibilidade", "18", "0,136700", 246, 6),
      read("B0S-Disp Saneamento", "18", "0,066500", 120, 6),
      read("EB5 - Tarif. Dispon. Residuos", "18", "0,551100", 992, 0),
    ];
    const result = { invoice: { id: inv.id }, extractedLines: zeroLines, extractedAmounts: { globalDiscountPct: null, globalDiscountAmount: null, footerDiscountAmount: null, vatSummary: [{ rate: 0, baseCents: 992, vatCents: 0 }, { rate: 6, baseCents: 366, vatCents: 22 }] } };
    await persistExtractedDraft(s.save, ORG, result as unknown as InvoiceImportResultDTO, "teste");
    const stored = await s.lineRepo.findByInvoiceId(ORG, inv.id);
    expect(stored[0]!.quantity).toBe(1);
    const r = await s.confirm.execute({ organizationId: ORG, id: inv.id, lines: asNewScreen(stored), saveAsPayable: false });
    expect(r.totalWithVat).toBe(1380);
    expect(r.totalVat).toBe(22);
  });

  test("linha alterada pelo utilizador não herda os textos: vale o que ele escreveu", async () => {
    const s = setup();
    const id = await importedDraft(s);
    const stored = await s.lineRepo.findByInvoiceId(ORG, id);
    const edited = asNewScreen(stored).map((l, i) => (i === 0 ? { ...l, unitCostWithoutVat: 200, totalWithVat: 1908 } : l));
    await expect(s.confirm.execute({ organizationId: ORG, id, lines: edited, saveAsPayable: false })).rejects.toThrow();
  });
});
