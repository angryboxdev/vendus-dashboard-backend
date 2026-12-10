import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ImportBankStatementUseCase } from "../../application/use-cases/import-bank-statement.use-case.js";
import { ResolvePartialStatementBalancesUseCase } from "../../application/use-cases/resolve-partial-statement-balances.use-case.js";
import { FakeBankStatementImportRepository } from "../fakes/fake-bank-statement-import-repository.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import type { ImportBankStatementCommand, ParsedMovement } from "../../domain/ports/in/bank-statement.ports.js";

/**
 * Extrato parcial (exportação sem saldos, de 1 a 10 com só a manhã do dia 10) e depois o extrato do
 * mês inteiro (com saldos): nenhum movimento repetido, nenhum perdido e o saldo bate (dados fictícios).
 */
const organizationId = mintOrganizationId("org-partial");
const ACCOUNT = "acc-1";
const d = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`);
const mv = (day: number, description: string, amount: number, movementType: "debit" | "credit", balanceAfter = 0): ParsedMovement => ({
  bookingDate: d(day),
  valueDate: d(day),
  description,
  amount,
  movementType,
  balanceAfter,
});

// Mês inteiro, por ordem cronológica, com o saldo do banco (abertura 100 000).
const FULL_MONTH: ParsedMovement[] = [
  mv(2, "CREDITO TPA 1", 20_000, "credit", 120_000),
  mv(3, "FORNECEDOR A", 5_000, "debit", 115_000),
  mv(10, "UBER *EATS 12.12EUR", 1_212, "debit", 113_788), // manhã do dia 10
  mv(10, "UBER *EATS 12.12EUR", 1_212, "debit", 112_576), // tarde: igual à da manhã
  mv(10, "CREDITO TPA 2", 30_000, "credit", 142_576),
  mv(20, "FORNECEDOR B", 2_576, "debit", 140_000),
];

/** Exportação parcial: até à manhã do dia 10, do mais recente para o mais antigo, sem saldos. */
const PARTIAL = [FULL_MONTH[2]!, FULL_MONTH[1]!, FULL_MONTH[0]!].map((m) => ({ ...m, balanceAfter: 0 }));

const command = (over: Partial<ImportBankStatementCommand>): ImportBankStatementCommand => ({
  organizationId,
  bankAccountId: ACCOUNT,
  bankName: "Millennium BCP",
  accountNumber: "0000000000001",
  periodStart: d(1),
  periodEnd: d(31),
  sourceType: "xlsx",
  openingBalance: 100_000,
  closingBalance: 140_000,
  movements: FULL_MONTH,
  ...over,
});

describe("Extrato parcial e depois o mês inteiro", () => {
  let statements: FakeBankStatementImportRepository;
  let movements: FakeBankMovementRepository;
  let importer: ImportBankStatementUseCase;
  let resolveBalances: ResolvePartialStatementBalancesUseCase;

  beforeEach(async () => {
    statements = new FakeBankStatementImportRepository();
    movements = new FakeBankMovementRepository();
    importer = new ImportBankStatementUseCase(statements, movements);
    resolveBalances = new ResolvePartialStatementBalancesUseCase(statements, movements);
    // Novembro já importado e fechado com 100 000.
    await importer.execute(command({
      periodStart: new Date("2026-11-01T00:00:00.000Z"),
      periodEnd: new Date("2026-11-30T00:00:00.000Z"),
      openingBalance: 90_000,
      closingBalance: 100_000,
      movements: [{ ...mv(1, "CREDITO TPA NOV", 10_000, "credit", 100_000), bookingDate: new Date("2026-11-27T00:00:00.000Z") }],
    }));
  });

  it("o saldo de abertura do parcial vem do fecho do extrato anterior", async () => {
    expect(await resolveBalances.execute(organizationId, ACCOUNT, PARTIAL)).toEqual({ openingBalance: 100_000, closingBalance: 113_788 });
  });

  it("os saldos do parcial ficam os do banco, mesmo com o ficheiro do mais recente para o mais antigo", async () => {
    const balances = await resolveBalances.execute(organizationId, ACCOUNT, PARTIAL);
    await importer.execute(command({ periodEnd: d(10), movements: PARTIAL, ...balances! }));

    const saved = (await movements.findByAccountAndPeriod(organizationId, ACCOUNT, d(1), d(31))).sort((a, b) => a.balanceAfter - b.balanceAfter);
    expect(saved.map((m) => m.balanceAfter)).toEqual([113_788, 115_000, 120_000]);
  });

  it("o mês inteiro depois do parcial só acrescenta o que faltava (a 2.ª Uber igual do dia 10 entra) e o saldo bate", async () => {
    const balances = await resolveBalances.execute(organizationId, ACCOUNT, PARTIAL);
    await importer.execute(command({ periodEnd: d(10), movements: PARTIAL, ...balances! }));

    const full = await importer.execute(command({ sourceType: "pdf" }));

    expect(full.skippedDuplicates).toBe(3);
    expect(full.importedMovementsCount).toBe(3);
    expect(full.balanceDifference).toBe(0);
    expect(await movements.findByAccountAndPeriod(organizationId, ACCOUNT, d(1), d(31))).toHaveLength(6);
  });

  it("um movimento a mais na conta (ex.: importado duas vezes) aparece como diferença de saldo", async () => {
    const balances = await resolveBalances.execute(organizationId, ACCOUNT, PARTIAL);
    await importer.execute(command({ periodEnd: d(10), movements: PARTIAL, ...balances! }));
    // O mesmo parcial outra vez, com a descrição escrita de outra forma: não é reconhecido como repetido.
    await importer.execute(command({ periodEnd: d(10), movements: PARTIAL.map((m) => (m.description === "FORNECEDOR A" ? { ...m, description: "FORNECEDOR  A LDA" } : m)), ...balances! }));

    const full = await importer.execute(command({ sourceType: "pdf" }));

    expect(full.balanceDifference).toBe(-5_000);
  });

  it("sem extrato anterior da conta não se adivinha o saldo", async () => {
    expect(await resolveBalances.execute(organizationId, "outra-conta", PARTIAL)).toBeNull();
  });
});
