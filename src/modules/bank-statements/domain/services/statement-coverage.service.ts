/**
 * Cobertura dos extratos numa janela de dias (spec `.scratch/aviso-mes-incompleto/spec.md` §4.1):
 * que dias de `[from, to]` estão cobertos pelo período de algum extrato da conta — ou por movimentos
 * importados nesse dia (Q4: importações antigas sem período fiável). Puro: sem relógio nem I/O.
 */

/** Intervalo de dias, inclusive, em `YYYY-MM-DD`. */
export interface DayRange {
  from: string;
  to: string;
}

export interface RangeCoverage {
  coveredDays: number;
  totalDays: number;
  /** Dias da janela sem cobertura, agrupados em intervalos seguidos, por ordem. */
  missingRanges: DayRange[];
  /** Último dia da janela coberto; `null` sem nenhum dia coberto. */
  lastCoveredDate: string | null;
}

export type AccountCoverageStatus = "complete" | "partial" | "missing";

const DAY_MS = 86_400_000;

/** Dia do calendário como inteiro (UTC), para unir períodos sem problemas de hora/fuso. */
export const dayNumberOf = (d: Date): number => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS);

const dayNumberOfIso = (iso: string): number => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / DAY_MS;
};

const isoOfDayNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);

/**
 * Une os períodos (sobrepostos ou não) e os dias com movimentos, e mede a janela `[from, to]`.
 * Janela vazia (`from > to`, ex.: mês corrente no dia 1 com a janela a acabar ontem) → 0 dias, nada em falta.
 */
export function rangeCoverage(
  periods: { start: Date; end: Date }[],
  from: string,
  to: string,
  movementDays: string[] = [],
): RangeCoverage {
  const first = dayNumberOfIso(from);
  const last = dayNumberOfIso(to);
  if (first > last) return { coveredDays: 0, totalDays: 0, missingRanges: [], lastCoveredDate: null };

  const covered = new Set<number>();
  for (const p of periods) {
    const a = Math.max(dayNumberOf(p.start), first);
    const b = Math.min(dayNumberOf(p.end), last);
    for (let d = a; d <= b; d++) covered.add(d);
  }
  for (const day of movementDays) {
    const d = dayNumberOfIso(day);
    if (d >= first && d <= last) covered.add(d);
  }

  const missingRanges: DayRange[] = [];
  let gapStart: number | null = null;
  let lastCovered: number | null = null;
  for (let d = first; d <= last; d++) {
    if (covered.has(d)) {
      lastCovered = d;
      if (gapStart !== null) {
        missingRanges.push({ from: isoOfDayNumber(gapStart), to: isoOfDayNumber(d - 1) });
        gapStart = null;
      }
    } else if (gapStart === null) {
      gapStart = d;
    }
  }
  if (gapStart !== null) missingRanges.push({ from: isoOfDayNumber(gapStart), to: isoOfDayNumber(last) });

  return {
    coveredDays: covered.size,
    totalDays: last - first + 1,
    missingRanges,
    lastCoveredDate: lastCovered === null ? null : isoOfDayNumber(lastCovered),
  };
}

/** Completa (inclui a janela vazia), parcial ou sem nenhum dia coberto. */
export function coverageStatus(c: Pick<RangeCoverage, "coveredDays" | "totalDays">): AccountCoverageStatus {
  if (c.coveredDays >= c.totalDays) return "complete";
  return c.coveredDays === 0 ? "missing" : "partial";
}

/** Primeiro e último dia do mês, `YYYY-MM-DD`. */
export function monthBounds(year: number, month: number): DayRange {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(days).padStart(2, "0")}` };
}
