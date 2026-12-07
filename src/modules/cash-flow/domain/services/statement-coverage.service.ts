import type { CoverageSummary, StatementCoverage } from "../entities/statement-coverage.js";

/** Dia anterior, YYYY-MM-DD (UTC). */
export function dayBefore(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10);
}

/**
 * Janela em que se esperam extratos. Num mês corrente (ainda a decorrer) acaba **ontem**: os extratos de
 * hoje ainda não existem (Q3). No dia 1 a janela fica vazia (`from > to`) e o mês conta como completo.
 * Num mês fechado é a janela inteira.
 */
export function expectedCoverageWindow(window: { from: string; to: string }, today: string): { from: string; to: string } {
  return window.to >= today ? { from: window.from, to: dayBefore(today) < window.to ? dayBefore(today) : window.to } : window;
}

/** Junta a severidade: completo → `none`; incompleto no mês corrente → `info`; incompleto e fechado → `warning`. */
export function summarizeCoverage(
  coverage: StatementCoverage,
  expected: { from: string; to: string },
  isCurrentMonth: boolean,
): CoverageSummary {
  const severity = coverage.complete ? "none" : isCurrentMonth ? "info" : "warning";
  return { ...coverage, severity, expectedFrom: expected.from, expectedTo: expected.to };
}
