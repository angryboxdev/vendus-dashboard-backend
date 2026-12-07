import type { BankStatementImportRepositoryPort } from "../../domain/ports/out/bank-statement-import-repository.port.js";
import type { CoverageAccountsReadPort } from "../../domain/ports/out/coverage-accounts-read.port.js";
import type { MovementDaysReadPort } from "../../domain/ports/out/movement-days-read.port.js";
import type {
  AccountCoverageDto,
  GetStatementCoveragePort,
  StatementCoverageDto,
  StatementCoverageQuery,
} from "../../domain/ports/in/statement-coverage.port.js";
import { coverageStatus, rangeCoverage } from "../../domain/services/statement-coverage.service.js";

const STATUS_ORDER = { missing: 0, partial: 1, complete: 2 } as const;

/**
 * Cobertura dos extratos por conta (spec `.scratch/aviso-mes-incompleto/spec.md`): todos os tipos de conta
 * (Q1); inativas só com extrato ou movimentos na janela (Q2); dias com movimentos contam como cobertos (Q4).
 */
export class GetStatementCoverageUseCase implements GetStatementCoveragePort {
  constructor(
    private readonly statements: Pick<BankStatementImportRepositoryPort, "findAll">,
    private readonly accounts: CoverageAccountsReadPort,
    private readonly movementDays: MovementDaysReadPort,
  ) {}

  async execute({ organizationId, from, to }: StatementCoverageQuery): Promise<StatementCoverageDto> {
    if (from > to) return { from, to, complete: true, accounts: [] };

    const [accounts, statements, days] = await Promise.all([
      this.accounts.listAccounts(organizationId),
      this.statements.findAll(organizationId),
      this.movementDays.listMovementDays(organizationId, from, to),
    ]);

    const periodsByAccount = new Map<string, { start: Date; end: Date }[]>();
    for (const s of statements) {
      if (!s.bankAccountId) continue;
      const list = periodsByAccount.get(s.bankAccountId) ?? [];
      list.push({ start: s.periodStart, end: s.periodEnd });
      periodsByAccount.set(s.bankAccountId, list);
    }
    const daysByAccount = new Map<string, string[]>();
    for (const d of days) {
      const list = daysByAccount.get(d.bankAccountId) ?? [];
      list.push(d.date);
      daysByAccount.set(d.bankAccountId, list);
    }

    const result: AccountCoverageDto[] = [];
    for (const account of accounts) {
      const coverage = rangeCoverage(periodsByAccount.get(account.id) ?? [], from, to, daysByAccount.get(account.id) ?? []);
      if (!account.isActive && coverage.coveredDays === 0) continue;
      result.push({
        accountId: account.id,
        bankId: account.bankId,
        label: account.label,
        type: account.type,
        isActive: account.isActive,
        status: coverageStatus(coverage),
        ...coverage,
      });
    }
    result.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.label.localeCompare(b.label, "pt"));

    return { from, to, complete: result.every((a) => a.status === "complete"), accounts: result };
  }
}
