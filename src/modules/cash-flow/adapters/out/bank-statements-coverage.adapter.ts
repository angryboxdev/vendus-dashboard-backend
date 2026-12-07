import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { GetStatementCoveragePort } from "../../../bank-statements/domain/ports/in/statement-coverage.port.js";
import type { StatementCoverage } from "../../domain/entities/statement-coverage.js";
import type { StatementCoverageReadPort } from "../../domain/ports/out/statement-coverage-read.port.js";

/** Bridges o `GetStatementCoveragePort` do módulo `bank-statements` (D10). */
export class BankStatementsCoverageAdapter implements StatementCoverageReadPort {
  constructor(private readonly getStatementCoverage: GetStatementCoveragePort) {}

  async coverage(organizationId: OrganizationId, from: string, to: string): Promise<StatementCoverage> {
    const r = await this.getStatementCoverage.execute({ organizationId, from, to });
    return {
      complete: r.complete,
      accounts: r.accounts.map((a) => ({
        accountId: a.accountId,
        bankId: a.bankId,
        label: a.label,
        type: a.type,
        isActive: a.isActive,
        status: a.status,
        coveredDays: a.coveredDays,
        totalDays: a.totalDays,
        missingRanges: a.missingRanges.map((m) => ({ from: m.from, to: m.to })),
        lastCoveredDate: a.lastCoveredDate,
      })),
    };
  }
}
