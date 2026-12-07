import { describe, it, expect } from "@jest/globals";
import { dayBefore, expectedCoverageWindow, summarizeCoverage } from "../../domain/services/statement-coverage.service.js";
import type { StatementCoverage } from "../../domain/entities/statement-coverage.js";

const incomplete: StatementCoverage = {
  complete: false,
  accounts: [{ accountId: "a1", bankId: "b1", label: "Banco A · Conta", type: "account", isActive: true, status: "missing", coveredDays: 0, totalDays: 30, missingRanges: [{ from: "2026-11-01", to: "2026-11-30" }], lastCoveredDate: null }],
};

describe("expectedCoverageWindow", () => {
  it("mês corrente: até ontem (Q3)", () => {
    expect(expectedCoverageWindow({ from: "2026-12-01", to: "2026-12-07" }, "2026-12-07")).toEqual({ from: "2026-12-01", to: "2026-12-06" });
  });
  it("dia 1 do mês corrente: janela vazia", () => {
    expect(expectedCoverageWindow({ from: "2026-12-01", to: "2026-12-01" }, "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-11-30" });
  });
  it("mês fechado: a janela inteira, mesmo visto no dia seguinte", () => {
    expect(expectedCoverageWindow({ from: "2026-11-01", to: "2026-11-30" }, "2026-12-01")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("dayBefore atravessa meses e anos", () => {
    expect(dayBefore("2026-03-01")).toBe("2026-02-28");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });
});

describe("summarizeCoverage", () => {
  const w = { from: "2026-11-01", to: "2026-11-30" };
  it("completo → none (o ecrã mostra o ✓ discreto, Q5)", () => {
    expect(summarizeCoverage({ complete: true, accounts: [] }, w, false)).toMatchObject({ severity: "none", expectedFrom: "2026-11-01", expectedTo: "2026-11-30" });
  });
  it("incompleto no mês corrente → info; num mês fechado → warning", () => {
    expect(summarizeCoverage(incomplete, w, true).severity).toBe("info");
    expect(summarizeCoverage(incomplete, w, false).severity).toBe("warning");
    expect(summarizeCoverage(incomplete, w, false).accounts).toEqual(incomplete.accounts);
  });
});
