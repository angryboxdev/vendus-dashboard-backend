import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Pagamento de uma ocorrência de recorrência (módulo payable-recurrences, via adapter): um movimento
 * ligado a uma ocorrência deixa-a «paga» (mesmo com valor diferente do previsto — decisão do utilizador);
 * desconciliar o movimento reabre-a, se foi ele que a pagou. `settle` lança `OccurrenceRequiresInvoiceError`
 * quando a ocorrência tem/exige fatura (o movimento tem de ser conciliado com a fatura).
 */
export interface OccurrencePaymentPort {
  /** `amountCents`: valor do movimento — sem fatura, a ocorrência fica com o real = soma dos movimentos ligados. */
  settle(organizationId: OrganizationId, input: { occurrenceId: string; movementId: string; paidAt: string; bankAccountId: string | null; amountCents?: number }): Promise<void>;
  reopen(organizationId: OrganizationId, input: { occurrenceId: string; movementId: string }): Promise<void>;
}
