import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Conta para os saldos do Fluxo de caixa, com o nome do banco. */
export interface AccountForBalancesDto {
  id: string;
  nickname: string | null;
  type: string;
  /** Nome do banco (null sem banco). */
  bankName: string | null;
}

/** Leitura das contas para o módulo cash-flow (F6b-3): só este módulo lê `bank_accounts` e `banks`. */
export interface ListAccountsForBalancesPort {
  execute(organizationId: OrganizationId): Promise<AccountForBalancesDto[]>;
}
