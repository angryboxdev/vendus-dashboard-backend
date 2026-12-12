import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { AccountForBalancesDto } from "../../domain/ports/in/finance-read.port.js";
import type { AccountsForBalancesStorePort } from "../../domain/ports/out/accounts-for-balances-store.port.js";

type AccountRow = { id: string; nickname: string | null; type: string; bank_id: string | null };

/** Contas e nome do banco (só leitura) para os saldos do Fluxo de caixa. SQL vindo do módulo cash-flow (F6b-3), igual. */
export class SupabaseAccountsForBalancesAdapter implements AccountsForBalancesStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async execute(organizationId: OrganizationId): Promise<AccountForBalancesDto[]> {
    const q = () => this.scopedQuery(organizationId);
    const [accounts, banks] = await Promise.all([q().table("bank_accounts").select("id, nickname, type, bank_id"), q().table("banks").select("id, name")]);
    if (accounts.error) throw new Error(accounts.error.message);
    if (banks.error) throw new Error(banks.error.message);
    const bankName = new Map(((banks.data ?? []) as unknown as { id: string; name: string }[]).map((b) => [b.id, b.name]));
    return ((accounts.data ?? []) as unknown as AccountRow[]).map((a) => ({
      id: a.id,
      nickname: a.nickname,
      type: a.type,
      bankName: a.bank_id ? (bankName.get(a.bank_id) ?? null) : null,
    }));
  }
}
