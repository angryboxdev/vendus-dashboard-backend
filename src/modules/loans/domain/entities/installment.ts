export type InstallmentPhase = "grace" | "amortization";

/** Uma prestação do plano (valores em cêntimos). */
export interface Installment {
  n: number;
  /** Vencimento efetivo (fim de semana → dia útil seguinte), AAAA-MM-DD. */
  dueDate: string;
  phase: InstallmentPhase;
  capitalCents: number;
  interestCents: number;
  /** Comissões do mês (acompanhamento + processamento). */
  feesCents: number;
  /** Imposto do selo sobre os juros. */
  interestStampCents: number;
  /** Imposto do selo sobre as comissões. */
  feesStampCents: number;
  totalCents: number;
  debtBeforeCents: number;
  debtAfterCents: number;
  /** TAN usada neste mês, em %. */
  tanPct: number;
}

export const stampCents = (i: Pick<Installment, "interestStampCents" | "feesStampCents">): number => i.interestStampCents + i.feesStampCents;
