/** Um movimento do dia com o saldo do extrato depois dele. Entradas positivas, saídas negativas. */
export interface DayMovement {
  signedCents: number;
  balanceAfterCents: number;
}

/**
 * Saldo no fim de um dia a partir dos movimentos desse dia, sem depender da ordem em que foram gravados:
 * o último é aquele cujo saldo não é o «saldo antes» de nenhum outro (saldo depois − valor). Em caso de
 * dúvida (saldos que não encadeiam), fica o último da lista.
 */
export function dayClosingBalance(movements: DayMovement[]): number | null {
  if (movements.length === 0) return null;
  const before = new Set(movements.map((m) => m.balanceAfterCents - m.signedCents));
  const ends = movements.filter((m) => !before.has(m.balanceAfterCents));
  return (ends.length === 1 ? ends[0]! : movements[movements.length - 1]!).balanceAfterCents;
}
