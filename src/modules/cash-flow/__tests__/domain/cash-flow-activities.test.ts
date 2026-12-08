import { buildCashFlowFlows, buildToClassify, PASS_THROUGH_CATEGORY_NAME } from "../../domain/services/cash-flow-activities.service.js";
import { dayClosingBalance } from "../../domain/services/day-balance.js";
import type { CostCenterCatalog } from "../../domain/entities/cash-flow.js";
import { catalog as base, credit, debit, emptySources } from "../fakes/builders.js";

// Catálogo fictício com o que interessa às atividades: CAPEX, sócios, empréstimos, contas próprias, passagens.
const catalog: CostCenterCatalog = {
  groups: [...base.groups, { id: "g-cap", code: "CAP", name: "Investimentos / CAPEX", sortOrder: 10 }],
  categories: [
    ...base.categories,
    { id: "c-equip", groupId: "g-cap", code: "CAP.01", name: "Equipamentos", financialType: "capex" },
    { id: "c-socios", groupId: "g-fdr", code: "FDR.01", name: "Retirada / Participação de Sócios", financialType: "off_dre" },
    { id: "c-emp", groupId: "g-fdr", code: "FDR.04", name: "Empréstimos / Financ.", financialType: "financial" },
    { id: "c-int", groupId: "g-fdr", code: "FDR.02", name: "Transferências Internas", financialType: "internal_transfer" },
    { id: "c-pass", groupId: "g-fdr", code: "FDR.06", name: PASS_THROUGH_CATEGORY_NAME, financialType: "transitory" },
    { id: "c-juros", groupId: "g-pes", code: "ADM.07", name: "Juros e encargos de financiamento", financialType: "financial" },
  ],
};

const flows = (current: Parameters<typeof buildCashFlowFlows>[0]["current"], sources = emptySources()) =>
  buildCashFlowFlows({ from: "2026-11-01", to: "2026-11-03", current, previous: { credits: [], debits: [] }, sources, catalog });
const sum = (f: ReturnType<typeof flows>, dir: "in" | "out", activity: string) =>
  f.lines.filter((l) => l.direction === dir && l.activity === activity).reduce((a, l) => a + l.amountCents, 0);

describe("fluxo de caixa por atividade (operacional | real)", () => {
  it("vendas e despesas da operação; CAPEX = investimento; sócios e empréstimos = financiamento", () => {
    const f = flows({
      credits: [
        credit({ id: "tpa", restaurantSale: "card", amountCents: 50_000, date: "2026-11-01" }),
        credit({ id: "uber", platform: "uber_eats", amountCents: 20_000, date: "2026-11-02" }),
        credit({ id: "socio", kind: "transfer_in", groupId: "g-fdr", categoryId: "c-socios", amountCents: 30_000, date: "2026-11-02" }),
        credit({ id: "emp", kind: "transfer_in", justificationType: "emprestimo_financiamento", amountCents: 100_000, date: "2026-11-03" }),
      ],
      debits: [
        debit({ id: "ing", categoryId: "c-ing", amountCents: 15_000, date: "2026-11-01" }),
        debit({ id: "forno", categoryId: "c-equip", amountCents: 40_000, date: "2026-11-02" }),
        debit({ id: "card", kind: "card_purchase", amountCents: 1_000, date: "2026-11-02" }),
      ],
    });
    expect(sum(f, "in", "operating")).toBe(70_000);
    expect(sum(f, "out", "operating")).toBe(16_000); // ingredientes + compra com cartão sem categoria
    expect(sum(f, "out", "investing")).toBe(40_000);
    expect(sum(f, "in", "financing")).toBe(130_000);
    expect(f.lines.find((l) => l.key === "in:operating:r:card")).toMatchObject({ label: "Terminal de pagamento (TPA)", count: 1 });
    expect(f.lines.find((l) => l.key === "in:operating:p:uber_eats")?.label).toBe("Uber Eats");
    expect(f.lines.find((l) => l.activity === "financing" && l.direction === "in" && l.label === "Retirada / Participação de Sócios")?.amountCents).toBe(30_000);
    expect(f.days[1]).toEqual({ date: "2026-11-02", inflow: { operating: 20_000, investing: 0, financing: 30_000, unclassified: 0 }, outflow: { operating: 1_000, investing: 40_000, financing: 0, unclassified: 0 } });
  });

  it("prestação do empréstimo: capital = financiamento, juros = operação (pela repartição do plano)", () => {
    const sources = { ...emptySources(), loanSplits: new Map([["prest", [{ groupId: "g-fdr", categoryId: "c-emp", cents: 120_000 }, { groupId: "g-pes", categoryId: "c-juros", cents: 30_000 }]]]) };
    const f = flows({ credits: [], debits: [debit({ id: "prest", amountCents: 150_000, justificationType: "contrato_recorrencia", reconciliationStatus: "justificado" })] }, sources);
    expect(sum(f, "out", "financing")).toBe(120_000);
    expect(sum(f, "out", "operating")).toBe(30_000);
  });

  it("transferências sem categoria por resolver = por classificar; resolvidas sem categoria = operação; contas próprias e passagens não contam", () => {
    const f = flows({
      credits: [
        credit({ id: "x", kind: "transfer_in", amountCents: 9_000, text: "TRF. P/O EXEMPLO LDA" }),
        credit({ id: "int", kind: "transfer_in", groupId: "g-fdr", categoryId: "c-int", amountCents: 5_000 }),
        credit({ id: "p-in", kind: "transfer_in", groupId: "g-fdr", categoryId: "c-pass", amountCents: 7_000 }),
      ],
      debits: [
        debit({ id: "y", kind: "transfer_out", amountCents: 4_000, text: "TRF P/ OUTRO" }),
        debit({ id: "sal", kind: "transfer_out", amountCents: 2_000, justificationType: "recibo_comprovativo", reconciliationStatus: "justificado" }),
        debit({ id: "cartao", kind: "internal_transfer", amountCents: 3_000 }),
        debit({ id: "p-out", groupId: "g-fdr", categoryId: "c-pass", amountCents: 7_000 }),
      ],
    });
    expect(sum(f, "in", "unclassified")).toBe(9_000);
    expect(sum(f, "out", "unclassified")).toBe(4_000);
    expect(sum(f, "out", "operating")).toBe(2_000);
    expect(f.lines.reduce((a, l) => a + l.amountCents, 0)).toBe(15_000);
    expect(f.passThrough).toEqual({ candidateCount: 0, confirmedCents: 7_000 });
  });

  it("por classificar (pedido à parte, com descritivos): os maiores movimentos", () => {
    const t = buildToClassify(
      { credits: [credit({ id: "x", kind: "transfer_in", amountCents: 9_000, text: "TRF. P/O EXEMPLO LDA" })], debits: [debit({ id: "y", kind: "transfer_out", amountCents: 4_000, text: "TRF P/ OUTRO" })] },
      emptySources(),
      catalog,
    );
    expect(t.unclassified.map((u) => [u.id, u.direction, u.label])).toEqual([["x", "in", "TRF. P/O EXEMPLO LDA"], ["y", "out", "TRF P/ OUTRO"]]);
  });

  it("passagem provável: entrada e saída por classificar com o mesmo valor até 7 dias (cada movimento num só par)", () => {
    const f = buildToClassify({
      credits: [credit({ id: "in1", kind: "transfer_in", amountCents: 1_009_741, date: "2026-11-17", text: "TRF. P/O EMPRESA A" })],
      debits: [
        debit({ id: "longe", kind: "transfer_out", amountCents: 1_009_741, date: "2026-11-30" }),
        debit({ id: "perto", kind: "transfer_out", amountCents: 1_009_741, date: "2026-11-19", text: "TRF P/ EMPRESA B" }),
        debit({ id: "outro", kind: "transfer_out", amountCents: 500, date: "2026-11-17" }),
      ],
    }, emptySources(), catalog);
    expect(f.passThroughCandidates).toEqual([
      { creditId: "in1", debitId: "perto", amountCents: 1_009_741, creditDate: "2026-11-17", debitDate: "2026-11-19", creditLabel: "TRF. P/O EMPRESA A", debitLabel: "TRF P/ EMPRESA B" },
    ]);
  });

  it("Stripe (venda online do site, sem categoria) = operação, «Vendas online (site)»", () => {
    const f = flows({ credits: [credit({ id: "s1", kind: "sales", onlineSale: true, amountCents: 5_000 }), credit({ id: "s2", kind: "sales", onlineSale: true, amountCents: 2_500 })], debits: [] });
    expect(f.lines).toEqual([expect.objectContaining({ key: "in:operating:r:online", label: "Vendas online (site)", amountCents: 7_500, count: 2 })]);
  });

  it("devolução abate às saídas da sua categoria (não é entrada)", () => {
    const f = flows({ credits: [credit({ id: "dev", justificationType: "devolucao", categoryId: "c-ing", amountCents: 1_500 })], debits: [debit({ id: "ing", categoryId: "c-ing", amountCents: 10_000 })] });
    expect(sum(f, "in", "operating")).toBe(0);
    expect(sum(f, "out", "operating")).toBe(8_500);
  });
});

describe("saldo no fim do dia", () => {
  it("encontra o último movimento pelo encadeamento dos saldos, seja qual for a ordem", () => {
    // 100 → +50 → 150 → −30 → 120 (gravados fora de ordem)
    expect(dayClosingBalance([{ signedCents: -30, balanceAfterCents: 120 }, { signedCents: 50, balanceAfterCents: 150 }])).toBe(120);
    expect(dayClosingBalance([])).toBeNull();
  });
});
