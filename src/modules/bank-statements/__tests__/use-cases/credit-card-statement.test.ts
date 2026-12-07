import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ImportBankStatementUseCase } from "../../application/use-cases/import-bank-statement.use-case.js";
import { LinkStatementToAccountUseCase } from "../../application/use-cases/link-statement-to-account.use-case.js";
import { FakeBankStatementImportRepository } from "../fakes/fake-bank-statement-import-repository.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { FakeBankAccountRead } from "../fakes/fake-bank-account-read.js";
import type { ImportBankStatementCommand } from "../../domain/ports/in/bank-statement.ports.js";

const organizationId = mintOrganizationId("org-a");
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

// Extrato fictício de um cartão de crédito: mostra a dívida (compra positiva, pagamento negativo).
const cardStatement = (bankAccountId?: string): ImportBankStatementCommand => ({
  organizationId,
  ...(bankAccountId && { bankAccountId }),
  bankName: "Banco Exemplo",
  accountNumber: "CARTAO-0000",
  periodStart: day("2026-06-01"),
  periodEnd: day("2026-06-30"),
  sourceType: "xlsx",
  openingBalance: 200_000,
  closingBalance: 50_000,
  movements: [
    { bookingDate: day("2026-06-01"), valueDate: day("2026-06-01"), description: "COMPRA 0000 GROSSISTA EXEMPLO", amount: 5_930, balanceAfter: 205_930, movementType: "credit" },
    { bookingDate: day("2026-06-20"), valueDate: day("2026-06-20"), description: "PAGAMENTO CARTAO", amount: 155_930, balanceAfter: 50_000, movementType: "debit" },
  ],
});

describe("Cartão de crédito: o extrato mostra a dívida", () => {
  it("importado para uma conta de cartão: compras são saídas, o pagamento é entrada, saldos negativos", async () => {
    const statements = new FakeBankStatementImportRepository();
    const movements = new FakeBankMovementRepository();
    const accounts = new FakeBankAccountRead();
    accounts.seed(organizationId, "card-1", undefined, "credit_card");
    const result = await new ImportBankStatementUseCase(statements, movements, accounts).execute(cardStatement("card-1"));

    const saved = await movements.findByStatementId(organizationId, result.id);
    const byDesc = Object.fromEntries(saved.map((m) => [m.description, m]));
    expect(byDesc["COMPRA 0000 GROSSISTA EXEMPLO"]).toMatchObject({ movementType: "debit", balanceAfter: -205_930, reconciliationStatus: "saida_nao_justificada" });
    expect(byDesc["PAGAMENTO CARTAO"]).toMatchObject({ movementType: "credit", balanceAfter: -50_000 });
    const statement = await statements.findById(organizationId, result.id);
    expect(statement).toMatchObject({ openingBalance: -200_000, closingBalance: -50_000 });
  });

  it("PDF do cartão (movimentos já no sentido da conta): não volta a inverter", async () => {
    const statements = new FakeBankStatementImportRepository();
    const movements = new FakeBankMovementRepository();
    const accounts = new FakeBankAccountRead();
    accounts.seed(organizationId, "card-1", undefined, "credit_card");
    const result = await new ImportBankStatementUseCase(statements, movements, accounts).execute({
      ...cardStatement("card-1"),
      sourceType: "pdf",
      openingBalance: 0,
      closingBalance: 0,
      movementsInAccountSense: true,
      movements: [
        { bookingDate: day("2026-06-01"), valueDate: day("2026-06-02"), description: "COMPRA 0000 GROSSISTA EXEMPLO", amount: 5_930, balanceAfter: -5_930, movementType: "debit" },
        { bookingDate: day("2026-06-30"), valueDate: day("2026-06-30"), description: "TRANSF P/CONTA EMPR", amount: 5_930, balanceAfter: 0, movementType: "credit" },
      ],
    });
    const saved = await movements.findByStatementId(organizationId, result.id);
    const byDesc = Object.fromEntries(saved.map((m) => [m.description, m]));
    expect(byDesc["COMPRA 0000 GROSSISTA EXEMPLO"]).toMatchObject({ movementType: "debit", balanceAfter: -5_930, reconciliationStatus: "saida_nao_justificada" });
    expect(byDesc["TRANSF P/CONTA EMPR"]).toMatchObject({ movementType: "credit", balanceAfter: 0 });
  });

  it("PDF do cartão escolhido a partir de uma conta à ordem: recusado, nada gravado", async () => {
    const statements = new FakeBankStatementImportRepository();
    const movements = new FakeBankMovementRepository();
    const accounts = new FakeBankAccountRead();
    accounts.seed(organizationId, "acc-1", undefined, "account");
    const hints = { template: "millennium_card_pdf" as const, bankName: "Millennium BCP", bic: null, iban: null, accountNumber: "CARTAO-0000", accountLabel: null, creditCard: { lastFourDigits: "0000", holderName: null, creditLimitCents: null, billingCycleDay: null } };
    await expect(
      new ImportBankStatementUseCase(statements, movements, accounts).execute({ ...cardStatement("acc-1"), movementsInAccountSense: true, autoAccount: hints }),
    ).rejects.toThrow(/extrato de cartão de crédito/);
    expect(await statements.findAll(organizationId)).toHaveLength(0);
  });

  it("numa conta à ordem nada muda", async () => {
    const statements = new FakeBankStatementImportRepository();
    const movements = new FakeBankMovementRepository();
    const accounts = new FakeBankAccountRead();
    accounts.seed(organizationId, "acc-1", undefined, "account");
    const result = await new ImportBankStatementUseCase(statements, movements, accounts).execute(cardStatement("acc-1"));
    const saved = await movements.findByStatementId(organizationId, result.id);
    expect(saved.find((m) => m.description.startsWith("COMPRA"))?.movementType).toBe("credit");
  });

  it("associar depois a uma conta de cartão troca o sentido (e voltar atrás desfaz)", async () => {
    const statements = new FakeBankStatementImportRepository();
    const movements = new FakeBankMovementRepository();
    const accounts = new FakeBankAccountRead();
    accounts.seed(organizationId, "card-1", undefined, "credit_card");
    accounts.seed(organizationId, "acc-1", undefined, "account");
    const result = await new ImportBankStatementUseCase(statements, movements).execute(cardStatement());
    const link = new LinkStatementToAccountUseCase(statements, accounts, movements);

    await link.execute({ organizationId, statementImportId: result.id, bankAccountId: "card-1" });
    let compra = (await movements.findByStatementId(organizationId, result.id)).find((m) => m.description.startsWith("COMPRA"))!;
    expect(compra).toMatchObject({ movementType: "debit", balanceAfter: -205_930, reconciliationStatus: "saida_nao_justificada", bankAccountId: "card-1" });
    expect(await statements.findById(organizationId, result.id)).toMatchObject({ openingBalance: -200_000 });

    await link.execute({ organizationId, statementImportId: result.id, bankAccountId: "acc-1" });
    compra = (await movements.findByStatementId(organizationId, result.id)).find((m) => m.description.startsWith("COMPRA"))!;
    expect(compra).toMatchObject({ movementType: "credit", balanceAfter: 205_930, reconciliationStatus: "conciliado_sem_fatura" });
  });
});
