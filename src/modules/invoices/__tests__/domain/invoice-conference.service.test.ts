import { Invoice } from "../../domain/entities/invoice.js";
import type { LedgerPayable } from "../../domain/ports/out/payables-ledger-read.port.js";
import { buildConference, conferenceMarkdown } from "../../domain/services/invoice-conference.service.js";
import { buildLedgerDocuments } from "../../domain/services/payables-summary.service.js";

const TODAY = "2026-12-04";

const inv = (n: string, total: number, date: string, extra: { due?: string; cat?: string; credit?: boolean } = {}) =>
  Invoice.create({
    supplierName: "Fornecedor",
    invoiceNumber: n,
    invoiceDate: new Date(date),
    dueDate: extra.due ? new Date(extra.due) : null,
    subtotalWithoutVat: total - Math.round(total * 0.19),
    totalVat: Math.round(total * 0.19),
    totalWithVat: total,
    documentType: extra.credit ? "credit_note" : "invoice",
    costCenterCategoryId: extra.cat ?? null,
  });

function scenario() {
  const partial = inv("FT 1", 10_000, "2026-11-03", { due: "2026-12-20", cat: "cat-merc" });
  const overdue = inv("FT 2", 5_000, "2026-11-10", { due: "2026-11-30", cat: "cat-merc" });
  const cash = inv("FT 3", 2_000, "2026-11-12", { cat: "cat-limp" }).markPaid(new Date("2026-11-12"), null, "Numerário");
  const transfer = inv("FT 4", 3_000, "2026-10-05").markPaid(new Date("2026-10-06"), null, "bank_transfer");
  const bankPaid = inv("FT 5", 4_000, "2026-10-08");
  const credit = inv("NC 1", 1_000, "2026-11-20", { credit: true, cat: "cat-merc" });
  const draft = Invoice.createFromImport({ supplierName: "X", supplierNifSnapshot: null, invoiceNumber: "R1", invoiceDate: new Date("2026-11-01"), dueDate: null, subtotalWithoutVat: 900, totalVat: 0, totalWithVat: 900, source: "pdf_import", attachmentUrl: null, aiConfidence: 0.9, requiresReview: true });
  const invoices = [partial, overdue, cash, transfer, bankPaid, credit, draft];
  const payables: LedgerPayable[] = [{ id: "ss", invoiceId: null, status: "pending", amountCents: 30_000, dueDate: "2026-12-20", supplierId: null, supplierName: "SS", description: "Contribuições" }];
  const allocated = { invoice: new Map([[partial.id, 4_000], [bankPaid.id, 4_000]]), payable: new Map<string, number>() };
  return { invoices, docs: buildLedgerDocuments({ invoices, payables, allocated }), ids: { partial, overdue, cash, transfer, bankPaid } };
}

describe("buildConference (página atual × regra nova)", () => {
  test("valor em dívida igual nas duas regras, mês a mês", () => {
    const { invoices, docs } = scenario();
    const r = buildConference(invoices, docs, TODAY);
    expect(r.months.map((m) => m.month)).toEqual(["2026-10", "2026-11"]);
    const nov = r.months[1]!;
    expect(nov.legacyOpenCents).toBe(6_000 + 5_000);
    expect(nov.newOpenCents).toBe(nov.legacyOpenCents);
    expect(r.totals.newOpenCents).toBe(r.totals.legacyOpenCents);
    expect(r.months.flatMap((m) => m.openMismatches)).toEqual([]);
  });

  test("mostra como as faturas se vão ver: pagas sem prova do banco, parcial, em atraso", () => {
    const { invoices, docs } = scenario();
    const [oct, nov] = buildConference(invoices, docs, TODAY).months;
    expect(nov!.states).toEqual({ partially_paid: 1, overdue: 1, paid_off_bank: 1 });
    expect(oct!.states).toEqual({ paid_pending_bank: 1, paid_confirmed: 1 });
    expect(oct!.paidWithoutBankProof + nov!.paidWithoutBankProof).toBe(2);
  });

  test("totais com sinal, IVA e categorias; nota de crédito à parte; rascunhos e contas sem fatura fora", () => {
    const { invoices, docs } = scenario();
    const r = buildConference(invoices, docs, TODAY);
    const nov = r.months[1]!;
    expect(nov.invoices).toBe(3);
    expect(nov.creditNotes).toBe(1);
    expect(nov.totalCents).toBe(10_000 + 5_000 + 2_000 - 1_000);
    expect(nov.byCategory).toEqual({ "cat-merc": 14_000, "cat-limp": 2_000 });
    expect(r.notInLedger).toEqual({ draft_ai: 1 });
    expect(r.obligationsWithoutInvoice).toEqual({ count: 1, openCents: 30_000 });
  });

  test("relatório em Markdown: agregado, com nomes de categorias e sem diferenças", () => {
    const { invoices, docs } = scenario();
    const md = conferenceMarkdown("Org teste", buildConference(invoices, docs, TODAY), (id) => (id === "cat-merc" ? "Mercadorias" : id));
    expect(md).toContain("✅ iguais");
    expect(md).toContain("| 2026-11 | 3 | 1 |");
    expect(md).toContain("Mercadorias 140,00 €");
    expect(md).toContain("Nenhuma: o valor em dívida é igual fatura a fatura.");
    expect(md).not.toContain("Fornecedor");
  });
});
