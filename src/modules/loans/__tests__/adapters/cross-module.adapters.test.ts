import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { BankStatementsAccountDebitsAdapter, FinancialBaseLoanCategoriesAdapter } from "../../adapters/out/cross-module.adapters.js";

const org = mintOrganizationId("org-a");
const cat = (id: string, code: string, name: string, groupId: string, financialType = "financial") => ({ id, code, name, groupId, financialType }) as never;

describe("Categorias do empréstimo", () => {
  it("capital pelo código FDR.04; cria «Juros e encargos de financiamento» no grupo ADM com o próximo código livre", async () => {
    const created: Record<string, unknown>[] = [];
    const adapter = new FinancialBaseLoanCategoriesAdapter(
      { execute: async () => [cat("c-fdr", "FDR.04", "Empréstimos / Financ.", "g-fdr"), cat("c-tax", "ADM.03", "Taxas Bancárias", "g-adm"), cat("c-seg", "ADM.05", "Seguros / Licenças", "g-adm", "administrative")] },
      { execute: async (cmd: Record<string, unknown>) => { created.push(cmd); return cat("c-new", String(cmd.code), String(cmd.name), String(cmd.groupId)); } } as never,
    );
    const r = await adapter.ensure(org);
    expect(r).toEqual({ capital: { groupId: "g-fdr", categoryId: "c-fdr" }, costs: { groupId: "g-adm", categoryId: "c-new" } });
    expect(created[0]).toMatchObject({ code: "ADM.06", groupId: "g-adm", financialType: "financial", affectsDre: true, vatDeductible: false });
  });

  it("se a categoria dos encargos já existe, não cria outra", async () => {
    let creates = 0;
    const adapter = new FinancialBaseLoanCategoriesAdapter(
      { execute: async () => [cat("c-fdr", "FDR.04", "Empréstimos / Financ.", "g-fdr"), cat("c-enc", "ADM.06", "Juros e encargos de financiamento", "g-adm")] },
      { execute: async () => { creates++; return null as never; } } as never,
    );
    expect((await adapter.ensure(org)).costs.categoryId).toBe("c-enc");
    expect(creates).toBe(0);
  });
});

describe("Movimentos da conta", () => {
  const movements = { execute: async () => [
    { id: "d1", date: "2026-07-22", amountCents: 28_902, movementType: "debit" as const, description: "COBRANCA  PRESTACAO 9819411144" },
    { id: "d2", date: "2026-07-27", amountCents: 681, movementType: "debit" as const, description: "FIDELIDADE COMPANHI" },
    { id: "c1", date: "2026-06-22", amountCents: 6_427_200, movementType: "credit" as const, description: "CONTRATACA O 9789191858" },
  ] };
  const adapter = new BankStatementsAccountDebitsAdapter(movements);

  it("débitos com o texto da prestação (espaços e maiúsculas indiferentes)", async () => {
    expect(await adapter.findDebits(org, { bankAccountId: "acc", descriptionContains: "cobranca prestacao", from: "2026-06-01", to: "2026-12-31" })).toEqual([{ id: "d1", date: "2026-07-22", amountCents: 28_902 }]);
  });

  it("desembolso: a entrada com o valor líquido", async () => {
    expect(await adapter.findDisbursement(org, { bankAccountId: "acc", amountCents: 6_427_200, from: "2026-06-22", to: "2026-07-02" })).toEqual({ id: "c1", date: "2026-06-22", amountCents: 6_427_200 });
  });
});
