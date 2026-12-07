import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { BankMovement, ReconciliationStatus, MovementType, RiskLevel } from "../../entities/bank-movement.js";

export interface BankMovementFilter {
  reconciliationStatus?: ReconciliationStatus;
  movementType?: MovementType;
  riskLevel?: RiskLevel;
  from?: Date;
  to?: Date;
}

/** Movimentos conciliados por uma regra («movimento recorrente»). */
export interface RuleUsage {
  ruleId: string;
  movementsCount: number;
  lastBookingDate: string | null; // YYYY-MM-DD
}

export interface BankMovementRepositoryPort {
  saveBulk(organizationId: OrganizationId, movements: BankMovement[]): Promise<void>;
  findByStatementId(
    organizationId: OrganizationId,
    statementImportId: string,
    filter?: BankMovementFilter
  ): Promise<BankMovement[]>;
  findByAccountAndPeriod(
    organizationId: OrganizationId,
    bankAccountId: string,
    from: Date,
    to: Date
  ): Promise<BankMovement[]>;
  /**
   * Saídas de todas as contas, entre duas datas (inclusive), ainda sem documento ligado
   * (`matched_entity_type` vazio): candidatas a pagamento de uma fatura em atraso.
   */
  findDebitsWithoutDocument(organizationId: OrganizationId, from: Date, to: Date): Promise<BankMovement[]>;
  findById(organizationId: OrganizationId, id: string): Promise<BankMovement | null>;
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<BankMovement[]>;
  update(organizationId: OrganizationId, movement: BankMovement): Promise<void>;
  existsByHash(organizationId: OrganizationId, deduplicationHash: string): Promise<boolean>;
  /** Tira a ligação à regra dos movimentos que ela conciliou (a classificação mantém-se). */
  detachRule(organizationId: OrganizationId, ruleId: string): Promise<void>;
  ruleUsage(organizationId: OrganizationId): Promise<RuleUsage[]>;
  /** Todos os movimentos de um extrato passam para a conta (associar o extrato a uma conta). */
  assignAccountByStatement(organizationId: OrganizationId, statementImportId: string, bankAccountId: string): Promise<void>;
}
