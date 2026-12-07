import type { BankStatementImportRepositoryPort } from "../../domain/ports/out/bank-statement-import-repository.port.js";
import type { BankAccountReadPort } from "../../domain/ports/out/bank-account-read.port.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";
import type { LinkStatementToAccountCommand, LinkStatementToAccountPort } from "../../domain/ports/in/bank-statement.ports.js";
import { StatementNotFoundError } from "../../domain/errors.js";
import { isCreditCardAccount } from "../../domain/services/credit-card.service.js";

export class LinkStatementToAccountUseCase implements LinkStatementToAccountPort {
  constructor(
    private readonly statementRepo: BankStatementImportRepositoryPort,
    private readonly bankAccountRead: BankAccountReadPort,
    /** Os movimentos do extrato passam para a conta — sem isto não apareciam no mês da conta. */
    private readonly movementRepo?: BankMovementRepositoryPort,
  ) {}

  async execute(command: LinkStatementToAccountCommand): Promise<void> {
    const { organizationId, statementImportId, bankAccountId } = command;
    const statement = await this.statementRepo.findById(organizationId, statementImportId);
    if (!statement) throw new StatementNotFoundError(statementImportId);

    const account = await this.bankAccountRead.findById(organizationId, bankAccountId);
    if (!account) throw new Error(`Bank account not found: ${bankAccountId}`);

    // De/para um cartão de crédito: o extrato do cartão mostra a dívida — troca o sentido dos movimentos
    // e o sinal dos saldos (ver `credit-card.service`). Entre contas do mesmo tipo nada muda.
    const previous = statement.bankAccountId ? await this.bankAccountRead.findById(organizationId, statement.bankAccountId) : null;
    const switchSide = isCreditCardAccount(previous) !== isCreditCardAccount(account);

    let linked = statement.linkAccount(bankAccountId);
    if (switchSide && this.movementRepo) linked = linked.updateBalances(-linked.openingBalance, -linked.closingBalance);
    await this.statementRepo.update(organizationId, linked);
    await this.movementRepo?.assignAccountByStatement(organizationId, statementImportId, bankAccountId);
    if (switchSide && this.movementRepo) {
      const movements = await this.movementRepo.findByStatementId(organizationId, statementImportId);
      for (const m of movements) await this.movementRepo.update(organizationId, m.switchCreditCardSide());
    }
  }
}
