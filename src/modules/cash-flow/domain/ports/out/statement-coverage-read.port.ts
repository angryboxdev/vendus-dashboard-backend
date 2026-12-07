import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { StatementCoverage } from "../../entities/statement-coverage.js";

/** Cobertura dos extratos por conta numa janela `[from, to]` (módulo bank-statements, ligado em `src/server.ts`). */
export interface StatementCoverageReadPort {
  coverage(organizationId: OrganizationId, from: string, to: string): Promise<StatementCoverage>;
}
