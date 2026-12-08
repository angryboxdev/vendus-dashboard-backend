import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { AccountBalance } from "../../domain/entities/cash-flow.js";
import type { BankBalanceReadPort } from "../../domain/ports/out/bank-balance-read.port.js";
import { dayClosingBalance } from "../../domain/services/day-balance.js";

type AccountRow = { id: string; nickname: string | null; type: string; bank_id: string | null };
type MovementRow = { booking_date: string; amount: number; movement_type: string; balance_after: number | null; created_at: string };

/** Saldos das contas à ordem (cartões de crédito fora) pelo `balance_after` dos movimentos importados. Só leitura. */
export class SupabaseBankBalanceReadAdapter implements BankBalanceReadPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async balances(organizationId: OrganizationId, from: string, to: string): Promise<AccountBalance[]> {
    const q = () => this.scopedQuery(organizationId);
    const [accounts, banks] = await Promise.all([q().table("bank_accounts").select("id, nickname, type, bank_id"), q().table("banks").select("id, name")]);
    if (accounts.error) throw new Error(accounts.error.message);
    if (banks.error) throw new Error(banks.error.message);
    const bankName = new Map(((banks.data ?? []) as unknown as { id: string; name: string }[]).map((b) => [b.id, b.name]));
    const rows = ((accounts.data ?? []) as unknown as AccountRow[]).filter((a) => a.type !== "credit_card");
    return Promise.all(
      rows.map(async (a) => ({
        accountId: a.id,
        bankName: a.bank_id ? (bankName.get(a.bank_id) ?? null) : null,
        accountName: a.nickname,
        openingCents: await this.closingOnOrBefore(organizationId, a.id, from, false),
        closingCents: await this.closingOnOrBefore(organizationId, a.id, to, true),
      })),
    );
  }

  /** Saldo no fim do último dia com movimentos antes de `date` (ou até `date`, inclusive). */
  private async closingOnOrBefore(organizationId: OrganizationId, accountId: string, date: string, inclusive: boolean): Promise<number | null> {
    const base = this.scopedQuery(organizationId).table("bank_movements").select("booking_date").eq("bank_account_id", accountId);
    const last = await (inclusive ? base.lte("booking_date", date) : base.lt("booking_date", date)).order("booking_date", { ascending: false }).limit(1);
    if (last.error) throw new Error(last.error.message);
    const day = ((last.data ?? []) as unknown as { booking_date: string }[])[0]?.booking_date?.slice(0, 10);
    if (!day) return null;
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movements")
      .select("booking_date, amount, movement_type, balance_after, created_at")
      .eq("bank_account_id", accountId)
      .eq("booking_date", day)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    const movements = ((data ?? []) as unknown as MovementRow[]).filter((m) => m.balance_after !== null);
    return dayClosingBalance(
      movements.map((m) => ({ signedCents: m.movement_type === "credit" ? Math.abs(m.amount) : -Math.abs(m.amount), balanceAfterCents: Number(m.balance_after) })),
    );
  }
}
