import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId, type OrganizationId } from "../../../../kernel/organization-id.js";
import { GetCashFlowUseCase } from "../../application/use-cases/get-cash-flow.use-case.js";
import { GetDreUseCase } from "../../application/use-cases/get-dre.use-case.js";
import type { StatementCoverage } from "../../domain/entities/statement-coverage.js";
import type { StatementCoverageReadPort } from "../../domain/ports/out/statement-coverage-read.port.js";
import { catalog, emptySources } from "../fakes/builders.js";

const organizationId = mintOrganizationId("org-a");

/** Devolve incompleto para as janelas em `missing`, completo para as outras; regista as janelas pedidas. */
class FakeCoverage implements StatementCoverageReadPort {
  asked: [string, string][] = [];
  constructor(private readonly missing: string[] = []) {}
  async coverage(_org: OrganizationId, from: string, to: string): Promise<StatementCoverage> {
    this.asked.push([from, to]);
    if (!this.missing.includes(from)) return { complete: true, accounts: [] };
    return {
      complete: false,
      accounts: [{ accountId: "c1", bankId: "b1", label: "Banco A · Cartão ···9999", type: "credit_card", isActive: true, status: "partial", coveredDays: 10, totalDays: 30, missingRanges: [{ from: "2026-11-11", to: "2026-11-30" }], lastCoveredDate: "2026-11-10" }],
    };
  }
}

const noBank = { listDebits: async () => [], listCredits: async () => [] };
const describe_ = { describe: () => ({ kind: "sales", platform: null }) };

function cashFlow(today: string, coverage: StatementCoverageReadPort | null) {
  return new GetCashFlowUseCase(noBank, { load: async () => emptySources() }, { load: async () => catalog }, describe_, () => today, coverage);
}

function dre(today: string, coverage: StatementCoverageReadPort | null) {
  return new GetDreUseCase(
    noBank,
    { load: async () => emptySources() },
    { load: async () => catalog },
    describe_,
    { sales: async () => ({ netCents: 0, vatCents: 0, byPaymentGrossCents: { card: 0, cash: 0, other: 0 } }) },
    { forMonth: async () => ({ own: null, previous: null }), save: async () => undefined },
    { recentNetRatios: async () => new Map() },
    { unpaidInvoices: async () => [] },
    () => today,
    null,
    null,
    coverage,
  );
}

describe("Fluxo de caixa — cobertura dos extratos", () => {
  it("mês fechado incompleto → warning, com as contas em falta; comparação completa → none", async () => {
    const coverage = new FakeCoverage(["2026-11-01"]);
    const r = await cashFlow("2026-12-07", coverage).execute({ organizationId, year: 2026, month: 11 });

    expect(coverage.asked).toEqual([["2026-11-01", "2026-11-30"], ["2026-10-01", "2026-10-31"]]);
    expect(r.coverage!.current).toMatchObject({ complete: false, severity: "warning", expectedTo: "2026-11-30" });
    expect(r.coverage!.current.accounts[0]!.missingRanges).toEqual([{ from: "2026-11-11", to: "2026-11-30" }]);
    expect(r.coverage!.previous).toMatchObject({ complete: true, severity: "none" });
  });

  it("mês corrente: pede até ontem e o aviso é informativo; comparação incompleta → warning", async () => {
    const coverage = new FakeCoverage(["2026-12-01", "2026-11-01"]);
    const r = await cashFlow("2026-12-07", coverage).execute({ organizationId, year: 2026, month: 12 });

    expect(coverage.asked).toEqual([["2026-12-01", "2026-12-06"], ["2026-11-01", "2026-11-07"]]);
    expect(r.coverage!.current.severity).toBe("info");
    expect(r.coverage!.previous.severity).toBe("warning");
  });

  it("sem a porta de cobertura → coverage null (resto do relatório igual)", async () => {
    const r = await cashFlow("2026-12-07", null).execute({ organizationId, year: 2026, month: 11 });
    expect(r.coverage).toBeNull();
    expect(r.totals).toBeDefined();
  });
});

describe("DRE — cobertura dos extratos", () => {
  it("só o mês da DRE, não a janela alargada de pagamentos (Q6)", async () => {
    const coverage = new FakeCoverage(["2026-11-01"]);
    const r = await dre("2026-12-07", coverage).execute({ organizationId, year: 2026, month: 11 });

    expect(coverage.asked).toEqual([["2026-11-01", "2026-11-30"]]);
    expect(r.coverage).toMatchObject({ complete: false, severity: "warning", expectedFrom: "2026-11-01", expectedTo: "2026-11-30" });
  });

  it("mês corrente completo → none; sem a porta → null", async () => {
    const r = await dre("2026-12-07", new FakeCoverage()).execute({ organizationId, year: 2026, month: 12 });
    expect(r.coverage).toMatchObject({ complete: true, severity: "none", expectedTo: "2026-12-06" });
    expect((await dre("2026-12-07", null).execute({ organizationId, year: 2026, month: 12 })).coverage).toBeNull();
  });
});
