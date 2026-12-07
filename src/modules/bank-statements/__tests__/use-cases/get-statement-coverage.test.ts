import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId, type OrganizationId } from "../../../../kernel/organization-id.js";
import { GetStatementCoverageUseCase } from "../../application/use-cases/get-statement-coverage.use-case.js";
import { BankStatementImport } from "../../domain/entities/bank-statement-import.js";
import type { CoverageAccount, CoverageAccountsReadPort } from "../../domain/ports/out/coverage-accounts-read.port.js";
import type { MovementDaysReadPort } from "../../domain/ports/out/movement-days-read.port.js";
import { FakeBankStatementImportRepository } from "../fakes/fake-bank-statement-import-repository.js";

const organizationId = mintOrganizationId("org-a");

class FakeAccounts implements CoverageAccountsReadPort {
  constructor(public accounts: CoverageAccount[] = []) {}
  async listAccounts(_org: OrganizationId) { return this.accounts; }
}
class FakeMovementDays implements MovementDaysReadPort {
  constructor(public days: { bankAccountId: string; date: string }[] = []) {}
  async listMovementDays(_org: OrganizationId, from: string, to: string) {
    return this.days.filter((d) => d.date >= from && d.date <= to);
  }
}

const account = (id: string, label: string, extra: Partial<CoverageAccount> = {}): CoverageAccount => ({ id, bankId: "bank-1", label, type: "account", isActive: true, ...extra });

function statement(bankAccountId: string | null, start: string, end: string) {
  return BankStatementImport.create({
    bankAccountId,
    bankName: "Banco Fictício",
    accountNumber: "000111222",
    periodStart: new Date(`${start}T00:00:00.000Z`),
    periodEnd: new Date(`${end}T00:00:00.000Z`),
    sourceType: "csv",
    openingBalance: 0,
    closingBalance: 0,
  });
}

describe("GetStatementCoverageUseCase", () => {
  let statements: FakeBankStatementImportRepository;
  let accounts: FakeAccounts;
  let days: FakeMovementDays;
  let useCase: GetStatementCoverageUseCase;

  beforeEach(() => {
    statements = new FakeBankStatementImportRepository();
    accounts = new FakeAccounts();
    days = new FakeMovementDays();
    useCase = new GetStatementCoverageUseCase(statements, accounts, days);
  });

  it("todas as contas cobertas → completo", async () => {
    accounts.accounts = [account("a1", "Banco A · Conta ···1111"), account("c1", "Banco A · Cartão ···9999", { type: "credit_card" })];
    await statements.save(organizationId, statement("a1", "2026-11-01", "2026-11-30"));
    await statements.save(organizationId, statement("c1", "2026-10-20", "2026-12-19"));

    const r = await useCase.execute({ organizationId, from: "2026-11-01", to: "2026-11-30" });
    expect(r.complete).toBe(true);
    expect(r.accounts.map((a) => a.status)).toEqual(["complete", "complete"]);
  });

  it("conta ativa sem extratos e cartão a meio → incompleto, as piores primeiro, com os dias em falta", async () => {
    accounts.accounts = [account("a1", "Banco A · Conta ···1111"), account("b1", "Banco B · Conta ···2222"), account("c1", "Banco A · Cartão ···9999", { type: "credit_card" })];
    await statements.save(organizationId, statement("a1", "2026-11-01", "2026-11-30"));
    await statements.save(organizationId, statement("c1", "2026-11-01", "2026-11-15"));

    const r = await useCase.execute({ organizationId, from: "2026-11-01", to: "2026-11-30" });
    expect(r.complete).toBe(false);
    expect(r.accounts.map((a) => [a.accountId, a.status])).toEqual([["b1", "missing"], ["c1", "partial"], ["a1", "complete"]]);
    expect(r.accounts[1]!.missingRanges).toEqual([{ from: "2026-11-16", to: "2026-11-30" }]);
    expect(r.accounts[1]!.type).toBe("credit_card");
    expect(r.accounts[1]!.bankId).toBe("bank-1");
  });

  it("conta inativa só conta se tiver extrato ou movimentos na janela (Q2)", async () => {
    accounts.accounts = [account("old", "Banco Z · Antiga", { isActive: false }), account("old2", "Banco Z · Antiga 2", { isActive: false })];
    await statements.save(organizationId, statement("old", "2026-11-01", "2026-11-10"));

    const r = await useCase.execute({ organizationId, from: "2026-11-01", to: "2026-11-30" });
    expect(r.accounts.map((a) => a.accountId)).toEqual(["old"]);
    expect(r.accounts[0]!.status).toBe("partial");

    const later = await useCase.execute({ organizationId, from: "2026-12-01", to: "2026-12-31" });
    expect(later).toEqual({ from: "2026-12-01", to: "2026-12-31", complete: true, accounts: [] });
  });

  it("dias com movimentos sem extrato contam como cobertos (Q4); extratos sem conta ficam de fora", async () => {
    accounts.accounts = [account("a1", "Banco A · Conta ···1111")];
    await statements.save(organizationId, statement(null, "2026-11-01", "2026-11-30"));
    days.days = [{ bankAccountId: "a1", date: "2026-11-02" }, { bankAccountId: "a1", date: "2026-11-03" }];

    const r = await useCase.execute({ organizationId, from: "2026-11-01", to: "2026-11-03" });
    expect(r.accounts[0]).toMatchObject({ status: "partial", coveredDays: 2, missingRanges: [{ from: "2026-11-01", to: "2026-11-01" }], lastCoveredDate: "2026-11-03" });
  });

  it("janela vazia (mês corrente no dia 1, até ontem) → completo sem ler nada", async () => {
    accounts.accounts = [account("a1", "Banco A · Conta ···1111")];
    const r = await useCase.execute({ organizationId, from: "2026-12-01", to: "2026-11-30" });
    expect(r).toEqual({ from: "2026-12-01", to: "2026-11-30", complete: true, accounts: [] });
  });
});
