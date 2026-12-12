import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { AccountForBalancesDto, ListAccountsForBalancesPort } from "../../domain/ports/in/finance-read.port.js";
import type { AccountsForBalancesStorePort } from "../../domain/ports/out/accounts-for-balances-store.port.js";

/** Porta de entrada da leitura dos saldos do Fluxo de caixa (F6b-3: o dono das tabelas lê). */
export class ListAccountsForBalancesUseCase implements ListAccountsForBalancesPort {
  constructor(private readonly store: AccountsForBalancesStorePort) {}

  execute(organizationId: OrganizationId): Promise<AccountForBalancesDto[]> {
    return this.store.execute(organizationId);
  }
}
