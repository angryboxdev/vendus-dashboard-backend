import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Um pagamento real de uma fatura, confirmado pela conciliação bancária (extrato do fornecedor). */
export interface InvoicePaymentLinkDto {
  invoiceId: string;
  /** Movimento que originou a alocação (várias faturas/NC liquidadas de uma vez partilham-no). */
  movementId: string;
  /** Data do movimento. */
  date: Date;
  /** Valor alocado a esta fatura, em euros — sinal preservado. */
  amount: number;
}

/**
 * Pagamentos das faturas para o módulo financial-base (F6b-8): só este módulo lê `bank_movement_entity_links`.
 * Contrato igual ao que a financial-base usava (o SQL veio de lá, sem alterações).
 */
export interface InvoicePaymentLinksPort {
  findByInvoiceIds(organizationId: OrganizationId, invoiceIds: string[]): Promise<InvoicePaymentLinkDto[]>;
}

/** Extratos importados de uma conta, para o módulo bank-accounts não apagar uma conta com extratos (F6b-8). */
export interface AccountStatementsCountPort {
  countForAccount(organizationId: OrganizationId, accountId: string): Promise<number>;
}
