import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { AccountCoverageStatus, DayRange } from "../../services/statement-coverage.service.js";

export interface StatementCoverageQuery {
  organizationId: OrganizationId;
  /** Janela `[from, to]`, inclusive, `YYYY-MM-DD`. `from > to` = janela vazia (tudo completo). */
  from: string;
  to: string;
}

export interface AccountCoverageDto {
  accountId: string;
  /** Banco da conta — o frontend abre `bank-statements/banks/:bankId/accounts/:accountId/:ano/:mês`. */
  bankId: string;
  /** Banco + conta, para mostrar (ex.: «Millennium BCP · Conta ···1234»). */
  label: string;
  type: "account" | "credit_card";
  isActive: boolean;
  status: AccountCoverageStatus;
  coveredDays: number;
  totalDays: number;
  missingRanges: DayRange[];
  lastCoveredDate: string | null;
}

export interface StatementCoverageDto {
  from: string;
  to: string;
  /** Todas as contas consideradas estão completas (sem contas → `true`). */
  complete: boolean;
  /** Contas consideradas (ativas; inativas só com extrato ou movimentos na janela), as incompletas primeiro. */
  accounts: AccountCoverageDto[];
}

/**
 * Cobertura dos extratos por conta numa janela de dias — para o cash-flow avisar de um mês incompleto
 * (spec `.scratch/aviso-mes-incompleto/spec.md`). Uso interno entre módulos; sem rota HTTP.
 */
export interface GetStatementCoveragePort {
  execute(query: StatementCoverageQuery): Promise<StatementCoverageDto>;
}
