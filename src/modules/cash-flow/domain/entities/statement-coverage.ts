/**
 * Cobertura dos extratos bancários numa janela (aviso de mês incompleto — spec
 * `.scratch/aviso-mes-incompleto/spec.md`). Vem do módulo bank-statements pela porta de saída
 * `StatementCoverageReadPort`; a severidade é regra deste módulo.
 */

export interface CoverageDayRange {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
}

export interface AccountStatementCoverage {
  accountId: string;
  /** Banco da conta (para o atalho «Importar extrato»). */
  bankId: string;
  /** «Banco · Conta». */
  label: string;
  type: "account" | "credit_card";
  isActive: boolean;
  status: "complete" | "partial" | "missing";
  coveredDays: number;
  totalDays: number;
  missingRanges: CoverageDayRange[];
  lastCoveredDate: string | null;
}

export interface StatementCoverage {
  complete: boolean;
  /** As incompletas primeiro. */
  accounts: AccountStatementCoverage[];
}

/**
 * - `none` — extratos completos (o ecrã mostra um ✓ discreto, Q5);
 * - `info` — mês corrente incompleto (os extratos chegam com atraso: aviso neutro, Q3);
 * - `warning` — mês fechado incompleto (aviso âmbar).
 */
export type CoverageSeverity = "none" | "info" | "warning";

export interface CoverageSummary extends StatementCoverage {
  severity: CoverageSeverity;
  /** Janela esperada: no mês corrente acaba ontem (Q3); `expectedFrom > expectedTo` = janela vazia. */
  expectedFrom: string;
  expectedTo: string;
}
