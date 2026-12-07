import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CreateLoanUseCase, GetLoanUseCase, ListLoansUseCase, LoanSplitsService, PreviewLoanUseCase, UpdateLoanUseCase } from "../../application/use-cases/loan.use-cases.js";
import type { LoanTermsProps } from "../../domain/entities/loan-terms.js";
import { FakeAccountDebits, FakeLoanCategories, FakeLoanRepository, FakeRecurrenceProvision } from "../fakes/loan-fakes.js";

const org = mintOrganizationId("org-a");
const other = mintOrganizationId("org-b");
const TODAY = () => "2026-12-07";
const TERMS: LoanTermsProps = {
  principalCents: 6_500_000, rateKind: "variable", fixedSpreadPct: 1.25, indexName: "Euribor 12m", indexPct: 2.804, tanPct: 4.054,
  graceMonths: 6, amortizationMonths: 54, modality: "equal_capital", contractDate: "2026-06-22", firstDueDate: "2026-07-22", dueDay: 22,
  openingFeePct: 0.5, openingFeeMinCents: 20_000, monitoringFeePct: 1, monitoringFeeMinCents: 21_000, processingFeeCents: 415, stampCreditPct: 0.6, stampFeesPct: 4,
};
// Extrato fictício da conta: as 5 prestações de carência (datas reais de cobrança) e o desembolso líquido.
const debit = (id: string, date: string, amountCents = 28_902) => ({ id, date, amountCents, account: "acc", description: "COBRANCA PRESTACAO 123" });
const DEBITS = [debit("jul", "2026-07-22"), debit("ago", "2026-08-24"), debit("set", "2026-09-22"), debit("out", "2026-10-22"), debit("nov", "2026-11-23")];
const CREDITS = [{ id: "desembolso", date: "2026-06-22", amountCents: 6_427_200, account: "acc" }];
const identity = { name: "Empréstimo de tesouraria", bankName: "Banco Exemplo", product: "Linha exemplo", reference: "OP-1", bankAccountId: "acc", debitDescription: "COBRANCA PRESTACAO" };

describe("Empréstimos — casos de uso", () => {
  let repo: FakeLoanRepository;
  let debits: FakeAccountDebits;
  let provision: FakeRecurrenceProvision;
  let categories: FakeLoanCategories;

  beforeEach(() => {
    repo = new FakeLoanRepository();
    debits = new FakeAccountDebits(DEBITS, CREDITS);
    provision = new FakeRecurrenceProvision();
    categories = new FakeLoanCategories();
  });

  it("pré-visualizar: 5 prestações batem ao cêntimo com o extrato e encontra o desembolso", async () => {
    const p = await new PreviewLoanUseCase(debits, TODAY).execute({ organizationId: org, bankAccountId: "acc", debitDescription: "COBRANCA PRESTACAO", terms: TERMS });
    expect(p.check).toEqual({ matched: 5, diff: 0, missing: 0 });
    expect(p.disbursement?.id).toBe("desembolso");
    expect(p.opening.netDisbursedCents).toBe(6_427_200);
    expect(p.summary).toMatchObject({ debtCents: 6_500_000, yearOpeningChargesCents: 72_800, yearCostsCents: 5 * 28_902 + 72_800 });
    expect(p.summary.next).toMatchObject({ n: 6, dueDate: "2026-12-22", totalCents: 28_902 });
    expect(p.summary.firstCapital).toMatchObject({ n: 7, totalCents: 149_272 });
  });

  it("criar adotando a recorrência e a regra existentes: não cria outras, põe o previsto de cada mês em aberto", async () => {
    const { id } = await new CreateLoanUseCase(repo, debits, provision, categories, TODAY).execute({ organizationId: org, ...identity, terms: TERMS, adoptRecurrenceId: "rec-existente", adoptRuleId: "rule-existente" });
    const loan = (await repo.findById(org, id))!;
    expect(loan.props).toMatchObject({ recurrenceId: "rec-existente", ruleId: "rule-existente", disbursementMovementId: "desembolso", costsCategory: { categoryId: "c-encargos" } });
    const f = provision.forecasts.get("rec-existente")!;
    // Todas as prestações em aberto (55) atualizam ocorrências que existam; só se criam até fevereiro (3 meses);
    // a recorrência fica com o valor de março (1.º mês depois do horizonte), o que o gerador usará a seguir.
    expect(f).toHaveLength(55);
    expect(f[0]).toEqual({ period: "2026-12", dueDate: "2026-12-22", amountCents: 28_902 });
    expect(f[1]).toEqual({ period: "2027-01", dueDate: "2027-01-22", amountCents: 149_272 });
    expect(provision.createUntil.get("rec-existente")).toBe("2027-03");
    expect(provision.estimates.get("rec-existente")).toBe(f.find((x) => x.period === "2027-03")!.amountCents);
    expect(provision.rules[0]).toMatchObject({ existingId: "rule-existente", bankAccountId: "acc", descriptionContains: "COBRANCA PRESTACAO", recurrenceId: "rec-existente" });
  });

  it("criar sem nada para adotar: cria recorrência (dia 22, 1.º mês) e regra; sem desembolso no extrato fica por ligar", async () => {
    const { id } = await new CreateLoanUseCase(repo, new FakeAccountDebits([], []), provision, categories, TODAY).execute({ organizationId: org, ...identity, terms: TERMS });
    expect(provision.recurrences[0]).toMatchObject({ existingId: null, dayOfMonth: 22, startDate: "2026-07-01", estimatedAmountCents: 28_902, supplierName: "Banco Exemplo" });
    expect((await repo.findById(org, id))!.props).toMatchObject({ recurrenceId: "rec-1", ruleId: "rule-1", disbursementMovementId: null });
  });

  it("lista e detalhe por organização; prestação sem débito e já vencida aparece em atraso", async () => {
    const { id } = await new CreateLoanUseCase(repo, debits, provision, categories, TODAY).execute({ organizationId: org, ...identity, terms: TERMS });
    const withoutNov = new FakeAccountDebits(DEBITS.slice(0, 4), CREDITS);
    const list = await new ListLoansUseCase(repo, withoutNov, TODAY).execute(org);
    expect(list).toEqual([expect.objectContaining({ id, recurrenceId: "rec-1", debtCents: 6_500_000, divergentCount: 1, next: { dueDate: "2026-12-22", amountCents: 28_902 } })]);
    expect(await new ListLoansUseCase(repo, withoutNov, TODAY).execute(other)).toEqual([]);
    const detail = (await new GetLoanUseCase(repo, withoutNov, TODAY).execute(org, id))!;
    expect(detail.installments.slice(0, 6).map((i) => i.state)).toEqual(["matched", "matched", "matched", "matched", "late", "forecast"]);
    expect(await new GetLoanUseCase(repo, withoutNov, TODAY).execute(other, id)).toBeNull();
  });

  it("nova TAN a partir de janeiro: só os meses seguintes mudam e os previstos acompanham", async () => {
    const { id } = await new CreateLoanUseCase(repo, debits, provision, categories, TODAY).execute({ organizationId: org, ...identity, terms: TERMS, adoptRecurrenceId: "rec" });
    await new UpdateLoanUseCase(repo, debits, provision, TODAY).execute({ organizationId: org, id, rateChange: { effectiveFrom: "2027-01-01", tanPct: 3.5 } });
    const f = provision.forecasts.get("rec")!;
    expect(f[0]!.amountCents).toBe(28_902); // dezembro ainda à taxa antiga
    expect(f[1]!.amountCents).toBeLessThan(149_272);
  });

  it("repartição para o cash-flow: capital → Empréstimos, juros + comissões + selo → encargos; encargos de contratação no mês", async () => {
    await new CreateLoanUseCase(repo, debits, provision, categories, TODAY).execute({ organizationId: org, ...identity, terms: TERMS, adoptRecurrenceId: "rec" });
    const svc = new LoanSplitsService(repo);
    const m = await svc.splits(org, [
      { key: "nov", recurrenceId: "rec", period: "2026-11", debitCents: 28_902 },
      { key: "jan", recurrenceId: "rec", period: "2027-01", debitCents: 149_272 },
      { key: "outra", recurrenceId: "nao-e-emprestimo", period: "2026-11", debitCents: 1_000 },
    ]);
    expect(m.get("nov")).toEqual([{ groupId: "g-adm", categoryId: "c-encargos", cents: 28_902, part: "costs" }]);
    expect(m.get("jan")).toEqual([
      { groupId: "g-fdr", categoryId: "c-emprestimos", cents: 120_370, part: "capital" },
      { groupId: "g-adm", categoryId: "c-encargos", cents: 28_902, part: "costs" },
    ]);
    expect(m.has("outra")).toBe(false);
    expect(await svc.openingCharges(org, "2026-06-01", "2026-06-30")).toEqual([expect.objectContaining({ date: "2026-06-22", cents: 72_800, categoryId: "c-encargos" })]);
    expect(await svc.openingCharges(org, "2026-07-01", "2026-07-31")).toEqual([]);
  });
});
