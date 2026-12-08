import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { AccountBalance } from "../../entities/cash-flow.js";

/** Saldo de cada conta à ordem no início e no fim de um período (pelo saldo do extrato). */
export interface BankBalanceReadPort {
  balances(organizationId: OrganizationId, from: string, to: string): Promise<AccountBalance[]>;
}
