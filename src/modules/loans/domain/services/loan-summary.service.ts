import type { Installment } from "../entities/installment.js";
import { stampCents } from "../entities/installment.js";
import type { OpeningCharges } from "./loan-schedule.service.js";
import { splitDebit, toleranceCents, type BankDebit, type DebitSplit, type InstallmentMatch } from "./installment-split.service.js";

export type InstallmentState = "matched" | "diff" | "late" | "forecast";

export interface InstallmentView extends Installment {
  state: InstallmentState;
  debit: BankDebit | null;
  /** Repartição do débito real (só com débito). */
  split: DebitSplit | null;
}

export interface LoanSummary {
  debtCents: number;
  next: InstallmentView | null;
  firstCapital: InstallmentView | null;
  /** Juros, comissões e selo pagos no ano de `today` (+ encargos da contratação, se for desse ano). */
  yearCostsCents: number;
  yearOpeningChargesCents: number;
  paidCapitalCents: number;
  paidPct: number;
  endDate: string;
  totalCostCents: number;
}

/**
 * Estado de cada prestação face ao extrato e os números da página:
 * - com débito: «matched» (dentro da tolerância) ou «diff»; repartido pelo débito real;
 * - sem débito: «late» se o vencimento (+5 dias) já passou, senão «forecast».
 */
export function viewInstallments(schedule: readonly Installment[], matches: readonly InstallmentMatch[], today: string, stampFeesPct: number): InstallmentView[] {
  const byN = new Map(matches.map((m) => [m.n, m]));
  return schedule.map((i) => {
    const m = byN.get(i.n);
    const debit = m?.debit ?? null;
    if (debit) {
      const within = Math.abs(debit.amountCents - i.totalCents) <= toleranceCents(i.totalCents);
      return { ...i, state: within ? "matched" : "diff", debit, split: splitDebit(i, debit.amountCents, stampFeesPct) };
    }
    const grace = new Date(`${i.dueDate}T00:00:00Z`);
    grace.setUTCDate(grace.getUTCDate() + 5);
    return { ...i, state: grace.toISOString().slice(0, 10) < today ? "late" : "forecast", debit: null, split: null };
  });
}

export function summarize(views: readonly InstallmentView[], principalCents: number, opening: OpeningCharges, contractDate: string, today: string): LoanSummary {
  const paid = views.filter((v) => v.split);
  const paidCapitalCents = paid.reduce((s, v) => s + v.split!.capitalCents, 0);
  const year = today.slice(0, 4);
  const yearOpeningChargesCents = contractDate.startsWith(year) ? opening.totalCents : 0;
  const yearCostsCents =
    paid.filter((v) => v.debit!.date.startsWith(year)).reduce((s, v) => s + v.split!.interestCents + v.split!.feesCents + v.split!.stampCents, 0) + yearOpeningChargesCents;
  const plannedCosts = views.reduce((s, v) => s + v.interestCents + v.feesCents + stampCents(v), 0);
  return {
    debtCents: principalCents - paidCapitalCents,
    next: views.find((v) => !v.debit && v.dueDate >= today) ?? views.find((v) => !v.debit) ?? null,
    firstCapital: views.find((v) => v.capitalCents > 0) ?? null,
    yearCostsCents,
    yearOpeningChargesCents,
    paidCapitalCents,
    paidPct: principalCents > 0 ? paidCapitalCents / principalCents : 0,
    endDate: views[views.length - 1]?.dueDate ?? contractDate,
    totalCostCents: plannedCosts + opening.totalCents,
  };
}
