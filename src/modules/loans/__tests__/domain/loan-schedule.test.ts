import { describe, it, expect } from "@jest/globals";
import { LoanTerms, type LoanTermsProps } from "../../domain/entities/loan-terms.js";
import { buildSchedule, dueDateFor, openingCharges } from "../../domain/services/loan-schedule.service.js";
import { inferTanPct, matchInstallments, splitDebit } from "../../domain/services/installment-split.service.js";

/**
 * Empréstimo piloto (condições do contrato, sem dados pessoais): 65 000 €, TAN 4,054 %, carência de 6
 * meses, 54 prestações de capital iguais. Os valores esperados são os do extrato real (289,02 € por mês na
 * carência; 64 272,00 € creditados) e os calculados pelas mesmas regras.
 */
const PILOT: LoanTermsProps = {
  principalCents: 6_500_000,
  rateKind: "variable",
  fixedSpreadPct: 1.25,
  indexName: "Euribor 12m",
  indexPct: 2.804,
  tanPct: 4.054,
  graceMonths: 6,
  amortizationMonths: 54,
  modality: "equal_capital",
  contractDate: "2026-06-22",
  firstDueDate: "2026-07-22",
  dueDay: 22,
  openingFeePct: 0.5,
  openingFeeMinCents: 20_000,
  monitoringFeePct: 1,
  monitoringFeeMinCents: 21_000,
  processingFeeCents: 415,
  stampCreditPct: 0.6,
  stampFeesPct: 4,
};
const terms = (over: Partial<LoanTermsProps> = {}) => LoanTerms.create({ ...PILOT, ...over });

describe("Plano de um empréstimo (piloto ao cêntimo)", () => {
  const plan = buildSchedule(terms());

  it("carência: 289,02 € = juros 219,59 + selo 8,78 + comissões 58,32 (54,17 + 4,15) + selo 2,33", () => {
    expect(plan).toHaveLength(60);
    const p = plan[0]!;
    expect(p).toMatchObject({ phase: "grace", capitalCents: 0, interestCents: 21_959, feesCents: 5_832, interestStampCents: 878, feesStampCents: 233, totalCents: 28_902 });
    expect(plan.slice(0, 6).every((x) => x.totalCents === 28_902 && x.capitalCents === 0)).toBe(true);
  });

  it("desembolso: 65 000 € − 325 € comissão − 13 € selo − 390 € selo do crédito = 64 272,00 € creditados", () => {
    expect(openingCharges(terms())).toEqual({ openingFeeCents: 32_500, openingFeeStampCents: 1_300, creditStampCents: 39_000, totalCents: 72_800, netDisbursedCents: 6_427_200 });
  });

  it("1.ª prestação com capital a 22/01/2027: 1 203,70 € de capital, 1 492,72 € no total", () => {
    const p = plan[6]!;
    expect(p).toMatchObject({ n: 7, dueDate: "2027-01-22", phase: "amortization", capitalCents: 120_370, totalCents: 149_272, debtAfterCents: 6_379_630 });
  });

  it("2.ª anuidade: a comissão de acompanhamento passa a ter base na dívida (13.ª = 1 461,09 €)", () => {
    expect(plan[12]).toMatchObject({ n: 13, feesCents: 5_230, totalCents: 146_109 });
  });

  it("a última prestação acerta o capital e a dívida fica a zero", () => {
    const last = plan[59]!;
    expect(last).toMatchObject({ n: 60, totalCents: 123_065, debtAfterCents: 0 });
    expect(plan.reduce((s, p) => s + p.capitalCents, 0)).toBe(6_500_000);
  });

  it("vencimento ao fim de semana passa para o dia útil seguinte (como os débitos reais de 24/08 e 23/11)", () => {
    expect(plan.slice(0, 5).map((p) => p.dueDate)).toEqual(["2026-07-22", "2026-08-24", "2026-09-22", "2026-10-22", "2026-11-23"]);
    expect(dueDateFor(2027, 1, 31)).toBe("2027-03-01"); // 28/02/2027 é domingo → 01/03
  });

  it("mudança de TAN aplica-se só dali em diante", () => {
    const changed = buildSchedule(terms(), [{ effectiveFrom: "2027-01-01", tanPct: 3.5 }]);
    expect(changed[5]!.interestCents).toBe(21_959);
    expect(changed[6]!.interestCents).toBe(Math.round((6_500_000 * 0.035) / 12));
  });
});

describe("Prestação constante (método francês)", () => {
  it("prestação igual em todos os meses (a última acerta cêntimos) e dívida a zero no fim", () => {
    const plan = buildSchedule(terms({ modality: "annuity", graceMonths: 0, amortizationMonths: 24, monitoringFeePct: 0, monitoringFeeMinCents: 0, processingFeeCents: 0, stampFeesPct: 0 }));
    const totals = new Set(plan.slice(0, -1).map((p) => p.totalCents));
    expect(totals.size).toBe(1);
    // A última acerta os arredondamentos acumulados (cêntimos), como nos planos dos bancos.
    expect(Math.abs(plan[23]!.totalCents - plan[0]!.totalCents)).toBeLessThanOrEqual(24);
    expect(plan[23]!.debtAfterCents).toBe(0);
  });
});

describe("Repartição de um débito real", () => {
  const plan = buildSchedule(terms());

  it("débito igual ao previsto → repartição exata do plano", () => {
    expect(splitDebit(plan[0]!, 28_902, 4)).toEqual({ capitalCents: 0, interestCents: 21_959, feesCents: 5_832, stampCents: 1_111, divergent: false, diffCents: 0 });
  });

  it("Euribor mudou: capital e comissões do plano, juros (e o seu selo) são o resto", () => {
    const s = splitDebit(plan[6]!, 148_000, 4);
    expect(s.capitalCents).toBe(120_370);
    expect(s.feesCents).toBe(5_832);
    expect(s.capitalCents + s.interestCents + s.feesCents + s.stampCents).toBe(148_000);
    expect(s.divergent).toBe(false);
    // juros reais 207,36 € (o resto 215,65 € ÷ 1,04) × 12 ÷ 65 000 € = 3,828 %
    expect(s.interestCents).toBe(20_736);
    expect(inferTanPct(plan[6]!, s)).toBe(3.828);
  });

  it("débito muito diferente do previsto → repartido em proporção e assinalado", () => {
    const s = splitDebit(plan[6]!, 50_000, 4);
    expect(s.divergent).toBe(true);
    expect(s.capitalCents + s.interestCents + s.feesCents + s.stampCents).toBe(50_000);
    expect(inferTanPct(plan[6]!, s)).toBeNull();
  });

  it("liga cada prestação ao débito do extrato mesmo com a cobrança adiada", () => {
    const m = matchInstallments(plan.slice(0, 6), [
      { id: "jul", date: "2026-07-22", amountCents: 28_902 },
      { id: "ago", date: "2026-08-24", amountCents: 28_902 },
      { id: "out", date: "2026-10-22", amountCents: 28_902 },
      { id: "nov", date: "2026-11-23", amountCents: 28_910 },
      { id: "outro", date: "2026-09-02", amountCents: 28_902 }, // longe do vencimento de setembro
    ]);
    expect(m.map((x) => [x.n, x.debit?.id ?? null, x.diffCents])).toEqual([
      [1, "jul", 0],
      [2, "ago", 0],
      [3, null, null],
      [4, "out", 0],
      [5, "nov", 8],
      [6, null, null],
    ]);
  });
});

describe("Validação dos termos", () => {
  it("recusa montante, prazos ou datas impossíveis", () => {
    expect(() => terms({ principalCents: 0 })).toThrow("montante");
    expect(() => terms({ amortizationMonths: 0 })).toThrow("amortização");
    expect(() => terms({ dueDay: 32 })).toThrow("dia de vencimento");
    expect(() => terms({ firstDueDate: "2026-06-01" })).toThrow("1.ª prestação");
  });
});
