import { describe, it, expect } from "@jest/globals";
import { coverageStatus, monthBounds, rangeCoverage } from "../../domain/services/statement-coverage.service.js";
import { monthCoverage } from "../../domain/services/account-month-stats.service.js";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const p = (start: string, end: string) => ({ start: d(start), end: d(end) });

describe("rangeCoverage", () => {
  it("janela toda coberta por um extrato que a ultrapassa", () => {
    const c = rangeCoverage([p("2026-10-25", "2026-12-05")], "2026-11-01", "2026-11-30");
    expect(c).toEqual({ coveredDays: 30, totalDays: 30, missingRanges: [], lastCoveredDate: "2026-11-30" });
    expect(coverageStatus(c)).toBe("complete");
  });

  it("buracos no início, no meio e no fim, agrupados em intervalos seguidos", () => {
    const c = rangeCoverage([p("2026-11-03", "2026-11-10"), p("2026-11-15", "2026-11-27")], "2026-11-01", "2026-11-30");
    expect(c.missingRanges).toEqual([
      { from: "2026-11-01", to: "2026-11-02" },
      { from: "2026-11-11", to: "2026-11-14" },
      { from: "2026-11-28", to: "2026-11-30" },
    ]);
    expect(c.coveredDays).toBe(8 + 13);
    expect(c.lastCoveredDate).toBe("2026-11-27");
    expect(coverageStatus(c)).toBe("partial");
  });

  it("extratos sobrepostos não contam dias a dobrar", () => {
    const c = rangeCoverage([p("2026-11-01", "2026-11-17"), p("2026-11-15", "2026-11-30")], "2026-11-01", "2026-11-30");
    expect(c.coveredDays).toBe(30);
    expect(c.missingRanges).toEqual([]);
  });

  it("sem extratos: tudo em falta", () => {
    const c = rangeCoverage([], "2026-12-01", "2026-12-06");
    expect(c).toEqual({ coveredDays: 0, totalDays: 6, missingRanges: [{ from: "2026-12-01", to: "2026-12-06" }], lastCoveredDate: null });
    expect(coverageStatus(c)).toBe("missing");
  });

  it("dias com movimentos contam como cobertos (importações antigas sem período fiável — Q4)", () => {
    const c = rangeCoverage([p("2026-11-01", "2026-11-10")], "2026-11-01", "2026-11-12", ["2026-11-12", "2026-10-31", "2026-11-13"]);
    expect(c.coveredDays).toBe(11);
    expect(c.missingRanges).toEqual([{ from: "2026-11-11", to: "2026-11-11" }]);
  });

  it("janela de um dia e janela vazia (from > to)", () => {
    expect(rangeCoverage([p("2026-12-01", "2026-12-01")], "2026-12-01", "2026-12-01").totalDays).toBe(1);
    const empty = rangeCoverage([], "2026-12-01", "2026-11-30");
    expect(empty).toEqual({ coveredDays: 0, totalDays: 0, missingRanges: [], lastCoveredDate: null });
    expect(coverageStatus(empty)).toBe("complete");
  });

  it("ano bissexto: fevereiro com 29 dias", () => {
    expect(monthBounds(2028, 2)).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(rangeCoverage([], "2028-02-01", "2028-02-29").totalDays).toBe(29);
  });
});

describe("monthCoverage (delega em rangeCoverage, resultado igual ao de antes)", () => {
  it("mês coberto em parte", () => {
    expect(monthCoverage([p("2026-09-15", "2026-09-30")], 2026, 9)).toEqual({ covered: true, partial: true, coveredDays: 16, daysInMonth: 30 });
  });
  it("mês todo e sem extratos", () => {
    expect(monthCoverage([p("2026-08-20", "2026-10-02")], 2026, 9)).toEqual({ covered: true, partial: false, coveredDays: 30, daysInMonth: 30 });
    expect(monthCoverage([], 2026, 2)).toEqual({ covered: false, partial: false, coveredDays: 0, daysInMonth: 28 });
  });
});
