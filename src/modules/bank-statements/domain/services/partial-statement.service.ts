/**
 * Extratos parciais sem saldos (ex.: exportação «Consulta de movimentos» do Millennium em XLSX/PDF,
 * de 1 a 10 do mês, pedido de 2026-12-10). Sem saldo por linha, o importador inventava os saldos a
 * partir de zero; aqui o saldo de abertura vem do que a conta já tem e a ordem dentro do dia é a do
 * banco — os saldos ficam reais e o extrato do mês inteiro reconhece depois os mesmos movimentos.
 */

export interface StatementBalanceRef {
  periodEnd: Date;
  closingBalance: number;
}

export interface StoredMovementRef {
  bookingDate: Date;
  amount: number;
  movementType: "debit" | "credit";
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const signed = (m: StoredMovementRef) => (m.movementType === "credit" ? m.amount : -m.amount);

/**
 * Saldo no fim do dia anterior ao 1.º movimento do ficheiro: fecho do último extrato da conta que
 * termina antes desse dia + os movimentos já gravados entre o fim desse extrato e esse dia.
 * `null` quando não há extrato anterior (o utilizador tem de indicar o saldo).
 */
export function openingBalanceBefore(firstDay: Date, statements: StatementBalanceRef[], stored: StoredMovementRef[]): number | null {
  const first = ymd(firstDay);
  const previous = statements
    .filter((s) => ymd(s.periodEnd) < first)
    .sort((a, b) => ymd(b.periodEnd).localeCompare(ymd(a.periodEnd)))[0];
  if (!previous) return null;
  const end = ymd(previous.periodEnd);
  const between = stored.filter((m) => ymd(m.bookingDate) > end && ymd(m.bookingDate) < first);
  return previous.closingBalance + between.reduce((s, m) => s + signed(m), 0);
}

/**
 * Ordem cronológica para calcular saldos. Os bancos exportam do mais recente para o mais antigo
 * (também dentro do dia): ordenar só pela data deixava os movimentos de cada dia ao contrário e os
 * saldos intermédios diferentes dos do banco.
 */
export function chronological<T extends { bookingDate: Date }>(movements: T[]): T[] {
  const newestFirst = movements.length > 1 && movements[0]!.bookingDate.getTime() > movements[movements.length - 1]!.bookingDate.getTime();
  const ordered = newestFirst ? [...movements].reverse() : [...movements];
  return ordered.sort((a, b) => a.bookingDate.getTime() - b.bookingDate.getTime());
}

/** Saldo após cada movimento, a partir do saldo de abertura (ordem cronológica). */
export function withRunningBalances<T extends StoredMovementRef & { balanceAfter: number }>(movements: T[], opening: number): T[] {
  let running = opening;
  return chronological(movements).map((m) => {
    running += signed(m);
    return { ...m, balanceAfter: running };
  });
}
