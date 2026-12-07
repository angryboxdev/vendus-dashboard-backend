import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { Loan } from "../../domain/entities/loan.js";
import { LoanTerms, type LoanTermsProps } from "../../domain/entities/loan-terms.js";
import { LoanNotFoundError } from "../../domain/errors.js";
import type {
  CreateLoanCommand,
  CreateLoanPort,
  GetLoanPort,
  InstallmentSplitRequest,
  ListLoansPort,
  LoanCharge,
  LoanDetail,
  LoanListItem,
  LoanPreview,
  LoanSplitsPort,
  PreviewLoanCommand,
  PreviewLoanPort,
  SplitShare,
  UpdateLoanCommand,
  UpdateLoanPort,
} from "../../domain/ports/in/loan.ports.js";
import type { AccountDebitsReadPort, LoanCategoriesPort, LoanRepositoryPort, RecurrenceProvisionPort } from "../../domain/ports/out/loan.ports.js";
import { buildSchedule, openingCharges, type RateChange } from "../../domain/services/loan-schedule.service.js";
import { matchInstallments, splitDebit, type BankDebit } from "../../domain/services/installment-split.service.js";
import { summarize, viewInstallments, type InstallmentView } from "../../domain/services/loan-summary.service.js";

export type Today = () => string;
const isoToday: Today = () => new Date().toISOString().slice(0, 10);
const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Plano + estado de cada prestação face ao extrato da conta (débitos com o texto da prestação). */
async function evaluate(
  organizationId: OrganizationId,
  debitsRead: AccountDebitsReadPort,
  input: { bankAccountId: string; debitDescription: string; terms: LoanTerms; rateChanges: RateChange[] },
  today: string,
) {
  const t = input.terms.props;
  const schedule = buildSchedule(input.terms, input.rateChanges);
  const lastDue = schedule[schedule.length - 1]!.dueDate;
  const debits = await debitsRead.findDebits(organizationId, {
    bankAccountId: input.bankAccountId,
    descriptionContains: input.debitDescription,
    from: addDays(t.firstDueDate, -3),
    to: lastDue < today ? addDays(lastDue, 5) : today,
  });
  const views = viewInstallments(schedule, matchInstallments(schedule, debits), today, t.stampFeesPct);
  const opening = openingCharges(input.terms);
  return { views, opening, summary: summarize(views, t.principalCents, opening, t.contractDate, today) };
}

/** Meses à frente com ocorrência criada já (mais do que isto encheria «A pagar» de previsões). */
export const FORECAST_HORIZON_MONTHS = 3;

/**
 * Previsto das prestações ainda sem débito: atualiza todas as ocorrências em previsão que já existam, cria
 * só as dos próximos meses (mais encheria «A pagar») e a recorrência fica com o valor do 1.º mês depois do
 * horizonte — o que o gerador mensal usa para os meses seguintes.
 */
function forecastsOf(views: InstallmentView[], today: string) {
  const open = views.filter((v) => !v.debit);
  const limit = addDays(today, FORECAST_HORIZON_MONTHS * 31);
  const afterHorizon = open.find((v) => v.dueDate > limit);
  return {
    forecasts: open.map((v) => ({ period: v.dueDate.slice(0, 7), dueDate: v.dueDate, amountCents: v.totalCents })),
    createUntilPeriod: limit.slice(0, 7),
    recurrenceEstimateCents: (afterHorizon ?? open[open.length - 1] ?? views[views.length - 1]!).totalCents,
  };
}

/** 3.º passo da gaveta: o plano comparado com o extrato, sem gravar nada. */
export class PreviewLoanUseCase implements PreviewLoanPort {
  constructor(private readonly debits: AccountDebitsReadPort, private readonly today: Today = isoToday) {}

  async execute(command: PreviewLoanCommand): Promise<LoanPreview> {
    const terms = LoanTerms.create(command.terms);
    const { views, opening, summary } = await evaluate(command.organizationId, this.debits, { ...command, terms, rateChanges: [] }, this.today());
    const disbursement = await this.debits.findDisbursement(command.organizationId, {
      bankAccountId: command.bankAccountId,
      amountCents: opening.netDisbursedCents,
      from: terms.props.contractDate,
      to: addDays(terms.props.contractDate, 10),
    });
    const due = views.filter((v) => v.state !== "forecast");
    return {
      opening,
      installments: views,
      check: { matched: due.filter((v) => v.state === "matched").length, diff: due.filter((v) => v.state === "diff").length, missing: due.filter((v) => v.state === "late").length },
      disbursement,
      summary,
    };
  }
}

/**
 * Grava o empréstimo: categorias, recorrência «Prestação» (criada ou adotada) com o valor previsto de cada
 * mês, movimento recorrente na conta (criado ou adotado) e o crédito do desembolso.
 */
export class CreateLoanUseCase implements CreateLoanPort {
  constructor(
    private readonly repo: LoanRepositoryPort,
    private readonly debits: AccountDebitsReadPort,
    private readonly provision: RecurrenceProvisionPort,
    private readonly categories: LoanCategoriesPort,
    private readonly today: Today = isoToday,
  ) {}

  async execute(command: CreateLoanCommand): Promise<{ id: string }> {
    const { organizationId } = command;
    const terms = LoanTerms.create(command.terms);
    const t = terms.props;
    const { capital, costs } = await this.categories.ensure(organizationId);
    const { views, opening } = await evaluate(organizationId, this.debits, { ...command, terms, rateChanges: [] }, this.today());

    const recurrenceId = await this.provision.ensureRecurrence(organizationId, {
      existingId: command.adoptRecurrenceId ?? null,
      name: command.name,
      supplierName: command.bankName,
      dayOfMonth: t.dueDay,
      startDate: `${t.firstDueDate.slice(0, 7)}-01`,
      estimatedAmountCents: views[0]!.totalCents,
      costsCategory: costs,
      notes: "Prestação de empréstimo: o valor de cada mês vem do plano (Empréstimos).",
    });
    await this.provision.setForecasts(organizationId, recurrenceId, forecastsOf(views, this.today()));
    const ruleId = await this.provision.ensureRule(organizationId, {
      existingId: command.adoptRuleId ?? null,
      name: `Prestação · ${command.name}`,
      bankAccountId: command.bankAccountId,
      descriptionContains: command.debitDescription,
      recurrenceId,
    });
    const disbursement = await this.debits.findDisbursement(organizationId, {
      bankAccountId: command.bankAccountId,
      amountCents: opening.netDisbursedCents,
      from: t.contractDate,
      to: addDays(t.contractDate, 10),
    });

    const loan = Loan.create({
      name: command.name,
      bankName: command.bankName,
      product: command.product,
      reference: command.reference,
      bankAccountId: command.bankAccountId,
      debitDescription: command.debitDescription,
      terms,
      recurrenceId,
      ruleId,
      disbursementMovementId: disbursement?.id ?? null,
      contractPath: null,
      capitalCategory: capital,
      costsCategory: costs,
    });
    await this.repo.save(organizationId, loan);
    return { id: loan.id };
  }
}

export class ListLoansUseCase implements ListLoansPort {
  constructor(private readonly repo: LoanRepositoryPort, private readonly debits: AccountDebitsReadPort, private readonly today: Today = isoToday) {}

  async execute(organizationId: OrganizationId): Promise<LoanListItem[]> {
    const loans = (await this.repo.findAll(organizationId)).filter((l) => l.props.status === "active");
    return Promise.all(
      loans.map(async (loan) => {
        const p = loan.props;
        const { views, summary } = await evaluate(organizationId, this.debits, p, this.today());
        return {
          id: p.id,
          name: p.name,
          bankName: p.bankName,
          product: p.product,
          reference: p.reference,
          bankAccountId: p.bankAccountId,
          debitDescription: p.debitDescription,
          recurrenceId: p.recurrenceId,
          principalCents: p.terms.props.principalCents,
          debtCents: summary.debtCents,
          next: summary.next ? { dueDate: summary.next.dueDate, amountCents: summary.next.totalCents } : null,
          endDate: summary.endDate,
          paidPct: summary.paidPct,
          divergentCount: views.filter((v) => v.state === "diff" || v.state === "late").length,
        };
      }),
    );
  }
}

export class GetLoanUseCase implements GetLoanPort {
  constructor(private readonly repo: LoanRepositoryPort, private readonly debits: AccountDebitsReadPort, private readonly today: Today = isoToday) {}

  async execute(organizationId: OrganizationId, id: string): Promise<LoanDetail | null> {
    const loan = await this.repo.findById(organizationId, id);
    if (!loan) return null;
    const p = loan.props;
    const { views, opening, summary } = await evaluate(organizationId, this.debits, p, this.today());
    return {
      id: p.id,
      name: p.name,
      bankName: p.bankName,
      product: p.product,
      reference: p.reference,
      bankAccountId: p.bankAccountId,
      debitDescription: p.debitDescription,
      terms: { ...p.terms.props },
      rateChanges: p.rateChanges,
      recurrenceId: p.recurrenceId,
      ruleId: p.ruleId,
      disbursementMovementId: p.disbursementMovementId,
      opening,
      installments: views,
      summary,
    };
  }
}

/** Corrige condições ou regista uma nova TAN; os valores previstos dos meses em aberto acompanham. */
export class UpdateLoanUseCase implements UpdateLoanPort {
  constructor(private readonly repo: LoanRepositoryPort, private readonly debits: AccountDebitsReadPort, private readonly provision: RecurrenceProvisionPort, private readonly today: Today = isoToday) {}

  async execute(command: UpdateLoanCommand): Promise<void> {
    const { organizationId } = command;
    let loan = await this.repo.findById(organizationId, command.id);
    if (!loan) throw new LoanNotFoundError(command.id);
    if (command.terms) loan = loan.withTerms(command.terms as LoanTermsProps);
    if (command.rateChange) loan = loan.withRateChange(command.rateChange);
    if (command.identity) loan = Loan.restore({ ...loan.props, ...Object.fromEntries(Object.entries(command.identity).filter(([, v]) => v !== undefined)), updatedAt: new Date() });
    await this.repo.update(organizationId, loan);
    if (loan.props.recurrenceId && (command.terms || command.rateChange)) {
      const { views } = await evaluate(organizationId, this.debits, loan.props, this.today());
      await this.provision.setForecasts(organizationId, loan.props.recurrenceId, forecastsOf(views, this.today()));
    }
  }
}

/**
 * Para o cash-flow: o débito de uma prestação repartido pelo plano (capital → Empréstimos, fora da DRE;
 * juros, comissões e selo → encargos de financiamento). A prestação é a do mês da ocorrência.
 */
export class LoanSplitsService implements LoanSplitsPort {
  constructor(private readonly repo: LoanRepositoryPort) {}

  async splits(organizationId: OrganizationId, requests: InstallmentSplitRequest[]): Promise<Map<string, SplitShare[]>> {
    const out = new Map<string, SplitShare[]>();
    if (requests.length === 0) return out;
    const loans = await this.repo.findByRecurrenceIds(organizationId, [...new Set(requests.map((r) => r.recurrenceId))]);
    const byRecurrence = new Map(loans.map((l) => [l.props.recurrenceId!, l]));
    const schedules = new Map<string, ReturnType<typeof buildSchedule>>();
    for (const r of requests) {
      const loan = byRecurrence.get(r.recurrenceId);
      if (!loan) continue;
      const schedule = schedules.get(loan.id) ?? buildSchedule(loan.props.terms, loan.props.rateChanges);
      schedules.set(loan.id, schedule);
      const installment = schedule.find((i) => i.dueDate.slice(0, 7) === r.period);
      if (!installment) continue;
      const s = splitDebit(installment, r.debitCents, loan.props.terms.props.stampFeesPct);
      const { capitalCategory: cap, costsCategory: cost } = loan.props;
      const shares: SplitShare[] = [];
      if (s.capitalCents > 0) shares.push({ ...cap, cents: s.capitalCents, part: "capital" });
      const costsCents = s.interestCents + s.feesCents + s.stampCents;
      if (costsCents > 0) shares.push({ ...cost, cents: costsCents, part: "costs" });
      out.set(r.key, shares);
    }
    return out;
  }

  async openingCharges(organizationId: OrganizationId, from: string, to: string): Promise<LoanCharge[]> {
    const loans = await this.repo.findAll(organizationId);
    return loans
      .filter((l) => l.props.terms.props.contractDate >= from && l.props.terms.props.contractDate <= to)
      .map((l) => ({
        date: l.props.terms.props.contractDate,
        cents: openingCharges(l.props.terms).totalCents,
        ...l.props.costsCategory,
        label: `Encargos de contratação · ${l.props.name}`,
      }))
      .filter((c) => c.cents > 0);
  }
}

export type { BankDebit };
