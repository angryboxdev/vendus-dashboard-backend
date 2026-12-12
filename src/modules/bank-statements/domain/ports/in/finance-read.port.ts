import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Parte de um movimento atribuída a um documento. */
export interface FinanceMovementLinkDto {
  entityType: "invoice" | "payable_entry" | "recurrence_occurrence";
  entityId: string;
  amountCents: number;
}

interface FinanceMovementBaseDto {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  /** Magnitude positiva. */
  amountCents: number;
  description: string;
  reconciliationStatus: string;
  justificationType: string | null;
  groupId: string | null;
  categoryId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
}

export interface FinanceDebitDto extends FinanceMovementBaseDto {
  matchedEntityType: string | null;
  matchedEntityId: string | null;
  links: FinanceMovementLinkDto[];
}

export type FinanceCreditDto = FinanceMovementBaseDto;

/** Movimento do dia com saldo do extrato (para o saldo no fim do dia). */
export interface FinanceDayMovementDto {
  signedCents: number;
  balanceAfterCents: number;
}

/**
 * Leituras dos movimentos para o Fluxo de caixa e a DRE (módulo cash-flow, F6b-3): só este módulo lê
 * `bank_movements` e `bank_movement_entity_links`.
 */
export interface BankMovementFinanceReadPort {
  listDebits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceDebitDto[]>;
  listCredits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceCreditDto[]>;
  /** Total já ligado a cada fatura (valor absoluto, todas as ligações). */
  allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>>;
  /**
   * Movimentos com saldo do último dia com movimentos da conta antes de `date` (ou até `date`, inclusive);
   * null sem nenhum movimento.
   */
  lastDayMovements(organizationId: OrganizationId, accountId: string, date: string, inclusive: boolean): Promise<FinanceDayMovementDto[] | null>;
}
