import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CoverageAccount, CoverageAccountsReadPort } from "../../domain/ports/out/coverage-accounts-read.port.js";
import type { ListBanksPort } from "../../../bank-accounts/domain/ports/in/bank-accounts.ports.js";

/** Delega no `ListBanksPort` do módulo bank-accounts: todas as contas de todos os bancos, com o nome do banco. */
export class BankAccountsCoverageAccountsAdapter implements CoverageAccountsReadPort {
  constructor(private readonly listBanks: ListBanksPort) {}

  async listAccounts(organizationId: OrganizationId): Promise<CoverageAccount[]> {
    const banks = await this.listBanks.execute({ organizationId });
    return banks.flatMap((bank) =>
      bank.accountPreviews.map((a) => ({ id: a.id, bankId: bank.id, label: `${bank.name} · ${a.label}`, type: a.type, isActive: a.isActive })),
    );
  }
}
