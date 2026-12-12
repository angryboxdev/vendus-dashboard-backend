import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Quantos extratos foram importados para uma conta (uma conta com extratos não se apaga). */
export interface AccountStatementCountPort {
  countStatements(organizationId: OrganizationId, accountId: string): Promise<number>;
}
