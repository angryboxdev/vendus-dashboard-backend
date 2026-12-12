import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Movimento associado a uma fatura (histórico da fatura). */
export interface InvoiceBankLinkDto {
  movementId: string;
  /** ISO 8601: quando foi associado. */
  linkedAt: string;
  /** YYYY-MM-DD */
  bookingDate: string;
  description: string;
  amountCents: number;
}

/**
 * Banco para o módulo invoices (F6b-6): só este módulo lê e escreve `bank_movement_entity_links` e
 * `bank_movements` por ele. Contrato igual ao que as Faturas usavam (o SQL veio de lá, sem alterações).
 */
export interface InvoiceBankAccessPort {
  /** Movimentos associados à fatura. */
  listLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLinkDto[]>;
  /**
   * Fatura apagada: tira as ligações dela e recalcula o estado de cada movimento afetado (sem ligações →
   * «saída não justificada» / «conciliado sem fatura»; com outras → «conciliado parcial»).
   */
  removeLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<void>;
  /** Número da fatura mudou: atualiza o rótulo das ligações. */
  renumberLinksForInvoice(organizationId: OrganizationId, invoiceId: string, newLabel: string): Promise<void>;
  /** Soma (com sinal) do valor ligado a cada fatura e a cada conta a pagar, de todas as ligações. */
  allocatedByEntity(organizationId: OrganizationId): Promise<{ invoice: Map<string, number>; payable: Map<string, number> }>;
}
