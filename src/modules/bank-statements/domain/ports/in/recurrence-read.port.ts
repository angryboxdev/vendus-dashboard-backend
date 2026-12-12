import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Movimento associado a uma ocorrência. */
export interface RecurrenceLinkedMovementDto {
  id: string;
  bookingDate: string; // YYYY-MM-DD
  /** Com sinal, como no extrato. */
  amountCents: number;
  description: string;
}

/**
 * Leituras do banco para o módulo payable-recurrences (F6b-5): só este módulo lê `bank_movements` e
 * `bank_movement_entity_links`. Contrato igual ao que as Recorrências usavam (SQL vindo de lá, sem alterações).
 */
export interface RecurrenceBankReadPort {
  /** Movimentos associados a cada ocorrência, pela tabela de ligações (ADR-0051). */
  movementsByOccurrence(organizationId: OrganizationId, occurrenceIds: string[]): Promise<Map<string, RecurrenceLinkedMovementDto[]>>;
  /** Soma (com sinal) do valor ligado a cada fatura. */
  allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>>;
}
