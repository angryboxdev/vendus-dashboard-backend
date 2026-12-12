import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { AccountStatementCountPort } from "../../domain/ports/out/account-statement-count.port.js";
import type { AccountStatementsCountPort } from "../../../bank-statements/domain/ports/in/supplier-statement-read.ports.js";

/**
 * Extratos de uma conta pelo módulo bank-statements (F6b-8; `createAccountStatementsCount()`, ligado em
 * `server.ts`). Antes este módulo lia `bank_statement_imports` diretamente.
 */
export class BankStatementsStatementCountAdapter implements AccountStatementCountPort {
  constructor(private readonly statements: AccountStatementsCountPort) {}

  countStatements(organizationId: OrganizationId, accountId: string): Promise<number> {
    return this.statements.countForAccount(organizationId, accountId);
  }
}
