import type { Installment } from "../entities/installment.js";

/** Repartição de um débito real de uma prestação (cêntimos). */
export interface DebitSplit {
  capitalCents: number;
  interestCents: number;
  feesCents: number;
  stampCents: number;
  /** O débito afasta-se do previsto além da tolerância (ou os juros dariam negativos): repartido em proporção do plano. */
  divergent: boolean;
  /** Débito − total previsto. */
  diffCents: number;
}

/** Tolerância para aceitar um débito como «a prestação do mês»: 2 € ou 2 % do previsto, o que for maior. */
export const toleranceCents = (expectedCents: number): number => Math.max(200, Math.round(expectedCents * 0.02));

/**
 * O extrato manda (ADR-0047): capital, comissões e o selo das comissões vêm do plano; os juros são o resto
 * (com o seu selo à taxa `stampFeesPct`). Assim uma mudança de Euribor fica certa no próprio mês.
 */
export function splitDebit(installment: Installment, debitCents: number, stampFeesPct: number): DebitSplit {
  const diffCents = debitCents - installment.totalCents;
  const fixed = installment.capitalCents + installment.feesCents + installment.feesStampCents;
  const rest = debitCents - fixed;
  if (Math.abs(diffCents) <= toleranceCents(installment.totalCents) && rest >= 0) {
    const interestCents = Math.round(rest / (1 + stampFeesPct / 100));
    return { capitalCents: installment.capitalCents, interestCents, feesCents: installment.feesCents, stampCents: installment.feesStampCents + (rest - interestCents), divergent: false, diffCents };
  }
  // Fora da tolerância: reparte-se em proporção do plano (nunca se inventa capital a mais).
  const parts = [installment.capitalCents, installment.interestCents, installment.feesCents, installment.interestStampCents + installment.feesStampCents];
  const sum = parts.reduce((a, b) => a + b, 0) || 1;
  const shares = parts.map((p) => Math.floor((p * debitCents) / sum));
  shares[1]! += debitCents - shares.reduce((a, b) => a + b, 0); // o arredondamento vai para os juros
  return { capitalCents: shares[0]!, interestCents: shares[1]!, feesCents: shares[2]!, stampCents: shares[3]!, divergent: true, diffCents };
}

/** TAN implícita num débito real: juros reais × 12 ÷ dívida antes da prestação, em % (3 casas). */
export function inferTanPct(installment: Installment, split: DebitSplit): number | null {
  if (split.divergent || installment.debtBeforeCents <= 0) return null;
  return Math.round(((split.interestCents * 12) / installment.debtBeforeCents) * 100 * 1000) / 1000;
}

export interface BankDebit {
  id: string;
  /** AAAA-MM-DD. */
  date: string;
  amountCents: number;
}

export interface InstallmentMatch {
  n: number;
  debit: BankDebit | null;
  /** Débito − previsto (null sem débito). */
  diffCents: number | null;
}

const dayNumber = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;

/**
 * Liga cada prestação vencida ao débito do extrato: o mais próximo do vencimento entre 3 dias antes e 5
 * depois (fins de semana e feriados empurram a cobrança). Um débito serve uma só prestação.
 */
export function matchInstallments(schedule: readonly Installment[], debits: readonly BankDebit[]): InstallmentMatch[] {
  const used = new Set<string>();
  return schedule.map((i) => {
    const due = dayNumber(i.dueDate);
    const candidates = debits
      .filter((d) => !used.has(d.id))
      .map((d) => ({ d, gap: dayNumber(d.date) - due }))
      .filter((c) => c.gap >= -3 && c.gap <= 5)
      .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap) || Math.abs(a.d.amountCents - i.totalCents) - Math.abs(b.d.amountCents - i.totalCents));
    const best = candidates[0]?.d ?? null;
    if (best) used.add(best.id);
    return { n: i.n, debit: best, diffCents: best ? best.amountCents - i.totalCents : null };
  });
}
