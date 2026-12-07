import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface CoverageAccount {
  id: string;
  label: string;
  type: "account" | "credit_card";
  isActive: boolean;
}

/** Contas bancárias da organização (módulo bank-accounts, ligado em `src/server.ts`). */
export interface CoverageAccountsReadPort {
  listAccounts(organizationId: OrganizationId): Promise<CoverageAccount[]>;
}
