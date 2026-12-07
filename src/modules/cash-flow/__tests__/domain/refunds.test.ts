import { buildDreReport, buildDreEntries, type BuildDreInput } from "../../domain/services/dre-report.service.js";
import { resolveDreParameters } from "../../domain/services/dre-parameters.service.js";
import { buildCashFlowReport } from "../../domain/services/cash-flow-report.service.js";
import { cashFlowPeriod } from "../../domain/services/cash-flow-period.js";
import { catalog, credit, debit, emptySources } from "../fakes/builders.js";

const noPayments = { card: 0, cash: 0, other: 0 };
const dreInput = (overrides: Partial<BuildDreInput> = {}): BuildDreInput => ({
  period: { year: 2026, month: 10, from: "2026-10-01", to: "2026-10-31", isCurrentMonth: false },
  debits: [],
  credits: [],
  sources: emptySources(),
  catalog,
  restaurant: { netCents: 0, vatCents: 0, byPaymentGrossCents: noPayments },
  parameters: resolveDreParameters(null, null),
  categoryNetRatios: new Map(),
  ...overrides,
});

describe("Devoluções / estornos (2026-12-07)", () => {
  const purchase = debit({ id: "compra", amountCents: 12_300, categoryId: "c-ing" });
  const refund = credit({ id: "dev", amountCents: 2_460, justificationType: "devolucao", reconciliationStatus: "justificado", categoryId: "c-ing" });

  it("DRE: a devolução abate à categoria, sem IVA", () => {
    const report = buildDreReport(dreInput({ debits: [purchase], credits: [refund] }));
    // 12 300 − 2 460 = 9 840 com IVA → 8 000 sem IVA (23%).
    expect(report.expenses.totalNetCents).toBe(8_000);
    expect(report.expenses.vatCents).toBe(1_840);
    expect(report.expenses.categories.find((c) => c.key === "g-opd")?.netCents).toBe(8_000);
    const entries = buildDreEntries(dreInput({ debits: [purchase], credits: [refund] }));
    expect(entries.find((e) => e.movementId === "dev")).toMatchObject({ grossCents: -2_460, netCents: -2_000 });
  });

  it("DRE: uma entrada com categoria mas SEM a justificação «devolucao» (ex.: Stripe) não abate nada", () => {
    const stripe = credit({ id: "stripe", amountCents: 40_000, justificationType: "recibo_comprovativo", reconciliationStatus: "justificado", categoryId: "c-ing" });
    expect(buildDreReport(dreInput({ debits: [purchase], credits: [stripe] })).expenses.totalNetCents).toBe(10_000);
  });

  it("DRE: devolução fora do mês ou no grupo «Fora da DRE» não conta", () => {
    const outside = credit({ ...refund, id: "x", date: "2026-11-02" });
    const offDre = credit({ ...refund, id: "y", categoryId: "c-iva" });
    expect(buildDreReport(dreInput({ debits: [purchase], credits: [outside, offDre] })).expenses.totalNetCents).toBe(10_000);
  });

  it("Fluxo de caixa: reduz o gasto da categoria e as saídas, não entra como receita", () => {
    const report = buildCashFlowReport({
      period: cashFlowPeriod(2026, 10, "2026-10-31"),
      current: { debits: [purchase], credits: [refund, credit({ id: "venda", amountCents: 50_000 })] },
      previous: { debits: [], credits: [] },
      sources: emptySources(),
      catalog,
    });
    expect(report.totals).toMatchObject({ inflowCents: 50_000, outflowCents: 12_300 - 2_460 });
    expect(report.categories.find((c) => c.key === "g-opd")?.amountCents).toBe(9_840);
    expect(report.inflowKinds).toEqual([{ movementKind: "sales", amountCents: 50_000, previousAmountCents: 0 }]);
    // A justificação conta só as saídas.
    expect(report.justification.totalCents).toBe(12_300);
  });
});
