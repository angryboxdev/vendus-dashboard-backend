import type { Installment } from "../entities/installment.js";
import type { LoanTerms } from "../entities/loan-terms.js";

/** Mudança da TAN a partir de uma data (comunicada pelo banco ou deduzida de um débito real). */
export interface RateChange {
  /** AAAA-MM-DD: aplica-se às prestações que vencem a partir desta data. */
  effectiveFrom: string;
  tanPct: number;
}

const round = (x: number): number => Math.round(x);
const pad = (n: number): string => String(n).padStart(2, "0");

/** Dia `day` do mês (`year`, `month0` 0-based), limitado ao último dia; sábado/domingo → dia útil seguinte. */
export function dueDateFor(year: number, month0: number, day: number): string {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const d = new Date(Date.UTC(year, month0, Math.min(day, last)));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** TAN aplicável a uma prestação: a da contratação ou a da última mudança com efeito até ao vencimento. */
function tanFor(due: string, base: number, changes: readonly RateChange[]): number {
  let tan = base;
  for (const c of [...changes].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))) if (c.effectiveFrom <= due) tan = c.tanPct;
  return tan;
}

/**
 * Plano de prestações, determinístico, pelas regras do contrato (confirmadas ao cêntimo no piloto):
 * - juros do mês = dívida × TAN ÷ 12 (arredondado ao cêntimo);
 * - comissão de acompanhamento = máx(% × base, mínimo) ÷ 12, com base = capital em dívida no início de
 *   cada anuidade (contada da 1.ª prestação);
 * - comissão de processamento fixa por prestação;
 * - imposto do selo arredondado à parte sobre os juros e sobre as comissões;
 * - carência: só juros e encargos; depois capital igual (`equal_capital`, a última acerta o resto) ou
 *   prestação constante (`annuity`);
 * - vencimento ao dia indicado, fim de semana → dia útil seguinte (sem feriados).
 */
export function buildSchedule(terms: LoanTerms, rateChanges: readonly RateChange[] = []): Installment[] {
  const t = terms.props;
  const total = terms.installmentsCount;
  const [y0, m0] = t.firstDueDate.split("-").map(Number) as [number, number];
  const equalCapital = round(t.principalCents / t.amortizationMonths);
  const rows: Installment[] = [];
  let debt = t.principalCents;
  let annuityBase = debt;
  // Prestação constante: fixada no início da amortização e recalculada só quando a TAN muda.
  let annuityPayment: number | null = null;
  let annuityTan: number | null = null;

  for (let n = 1; n <= total; n++) {
    if ((n - 1) % 12 === 0) annuityBase = debt;
    const dueDate = dueDateFor(y0, m0 - 1 + (n - 1), t.dueDay);
    const tanPct = tanFor(dueDate, t.tanPct, rateChanges);
    const monthlyRate = tanPct / 100 / 12;
    const interestCents = round(debt * monthlyRate);
    const monitoring = t.monitoringFeePct > 0 || t.monitoringFeeMinCents > 0 ? round(Math.max((annuityBase * t.monitoringFeePct) / 100, t.monitoringFeeMinCents) / 12) : 0;
    const feesCents = monitoring + t.processingFeeCents;
    const interestStampCents = round((interestCents * t.stampFeesPct) / 100);
    const feesStampCents = round((feesCents * t.stampFeesPct) / 100);

    let capitalCents = 0;
    if (n > t.graceMonths) {
      const remaining = total - n + 1;
      if (n === total) capitalCents = debt;
      else if (t.modality === "equal_capital") capitalCents = Math.min(equalCapital, debt);
      else {
        if (annuityPayment === null || annuityTan !== tanPct) {
          annuityPayment = round(monthlyRate === 0 ? debt / remaining : (debt * monthlyRate) / (1 - (1 + monthlyRate) ** -remaining));
          annuityTan = tanPct;
        }
        capitalCents = Math.min(annuityPayment - interestCents, debt);
      }
    }
    const debtBeforeCents = debt;
    debt -= capitalCents;
    rows.push({
      n,
      dueDate,
      phase: n <= t.graceMonths ? "grace" : "amortization",
      capitalCents,
      interestCents,
      feesCents,
      interestStampCents,
      feesStampCents,
      totalCents: capitalCents + interestCents + feesCents + interestStampCents + feesStampCents,
      debtBeforeCents,
      debtAfterCents: debt,
      tanPct,
    });
  }
  return rows;
}

export interface OpeningCharges {
  openingFeeCents: number;
  openingFeeStampCents: number;
  creditStampCents: number;
  totalCents: number;
  /** Valor creditado na conta à ordem no desembolso. */
  netDisbursedCents: number;
}

/** Encargos cobrados na contratação (descontados no crédito do desembolso). */
export function openingCharges(terms: LoanTerms): OpeningCharges {
  const t = terms.props;
  const openingFeeCents = t.openingFeePct > 0 || t.openingFeeMinCents > 0 ? Math.max(round((t.principalCents * t.openingFeePct) / 100), t.openingFeeMinCents) : 0;
  const openingFeeStampCents = round((openingFeeCents * t.stampFeesPct) / 100);
  const creditStampCents = round((t.principalCents * t.stampCreditPct) / 100);
  const totalCents = openingFeeCents + openingFeeStampCents + creditStampCents;
  return { openingFeeCents, openingFeeStampCents, creditStampCents, totalCents, netDisbursedCents: t.principalCents - totalCents };
}
