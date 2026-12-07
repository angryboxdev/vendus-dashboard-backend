import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { categorizeDebit, collectExpenseReferences } from "../../domain/services/expense-categorizer.service.js";
import { countedDebits } from "../../domain/services/cash-flow-report.service.js";
import { LoanAwareExpenseSourceRead, LoanChargesBankMovementRead } from "../../adapters/out/loan-split.adapters.js";
import type { CostCenterCatalog, ExpenseSources } from "../../domain/entities/cash-flow.js";
import type { LoanSplitReadPort } from "../../domain/ports/out/loan-split-read.port.js";
import { debit, emptySources } from "../fakes/builders.js";

// Catálogo fictício com as categorias do empréstimo: capital fora da DRE, encargos financeiros.
const catalog: CostCenterCatalog = {
  groups: [
    { id: "g-adm", code: "ADM", name: "Administrativo & Financeiro", sortOrder: 3 },
    { id: "g-fdr", code: "FDR", name: "Fora da DRE", sortOrder: 9 },
  ],
  categories: [
    { id: "c-taxas", groupId: "g-adm", code: "ADM.03", name: "Taxas Bancárias", financialType: "financial" },
    { id: "c-enc", groupId: "g-adm", code: "ADM.06", name: "Juros e encargos de financiamento", financialType: "financial" },
    { id: "c-emp", groupId: "g-fdr", code: "FDR.04", name: "Empréstimos / Financ.", financialType: "financial" },
  ],
};
const org = mintOrganizationId("org-a");

// Débito de janeiro: 1 492,72 € = 1 203,70 € de capital + 289,02 € de encargos; com categoria própria (regra antiga).
const prestacao = debit({ id: "m-jan", amountCents: 149_272, matchedEntityType: "recurrence_occurrence", matchedEntityId: "occ-jan", groupId: "g-adm", categoryId: "c-taxas" });
const withSplit = (): ExpenseSources => ({
  ...emptySources(),
  occurrences: new Map([["occ-jan", { invoiceId: null, groupId: "g-adm", categoryId: "c-taxas", period: "2027-01", label: "Prestação", recurrenceId: "rec-1" }]]),
  loanSplits: new Map([["m-jan", [{ groupId: "g-fdr", categoryId: "c-emp", cents: 120_370 }, { groupId: "g-adm", categoryId: "c-enc", cents: 28_902 }]]]),
});

describe("Prestações de empréstimos no fluxo de caixa e na DRE", () => {
  it("a repartição do empréstimo manda, mesmo com categoria própria no movimento; sem IVA", () => {
    expect(categorizeDebit(prestacao, withSplit(), catalog).map((s) => [s.categoryId, s.amountCents, s.netRatio])).toEqual([
      ["c-emp", 120_370, 1],
      ["c-enc", 28_902, 1],
    ]);
  });

  it("fluxo de caixa: o capital (Fora da DRE) não conta como despesa; os encargos sim", () => {
    const [counted] = countedDebits([prestacao], withSplit(), catalog);
    expect(counted!.amountCents).toBe(28_902);
    expect(counted!.shares.map((s) => s.categoryId)).toEqual(["c-enc"]);
  });

  it("recolhe a ligação débito → ocorrência mesmo quando o movimento tem categoria própria", () => {
    expect(collectExpenseReferences([prestacao]).occurrenceDebits).toEqual([{ movementId: "m-jan", occurrenceId: "occ-jan", amountCents: 149_272 }]);
  });

  it("fontes: pede a repartição pela recorrência e mês da ocorrência, com o valor do débito", async () => {
    const asked: unknown[] = [];
    const loans: LoanSplitReadPort = {
      splits: async (_o, reqs) => { asked.push(...reqs); return new Map([["m-jan", [{ groupId: "g-fdr", categoryId: "c-emp", cents: 120_370 }]]]); },
      openingCharges: async () => [],
    };
    const base = { load: async () => ({ ...emptySources(), occurrences: withSplit().occurrences }) };
    const sources = await new LoanAwareExpenseSourceRead(base, loans).load(org, collectExpenseReferences([prestacao]));
    expect(asked).toEqual([{ key: "m-jan", recurrenceId: "rec-1", period: "2027-01", debitCents: 149_272 }]);
    expect(sources.loanSplits?.get("m-jan")).toHaveLength(1);
  });

  it("DRE: os encargos da contratação entram como saída do dia da contratação, na categoria dos encargos", async () => {
    const loans: LoanSplitReadPort = {
      splits: async () => new Map(),
      openingCharges: async (_o, from, to) => (from <= "2026-06-22" && to >= "2026-06-22" ? [{ date: "2026-06-22", cents: 72_800, groupId: "g-adm", categoryId: "c-enc", label: "Encargos de contratação · Empréstimo" }] : []),
    };
    const base = { listDebits: async () => [], listCredits: async () => [] };
    const debits = await new LoanChargesBankMovementRead(base, loans).listDebits(org, "2026-06-01", "2026-06-30");
    expect(debits).toEqual([expect.objectContaining({ date: "2026-06-22", amountCents: 72_800, categoryId: "c-enc", vatRate: 0 })]);
    expect(await new LoanChargesBankMovementRead(base, loans).listDebits(org, "2026-07-01", "2026-07-31")).toEqual([]);
  });
});
