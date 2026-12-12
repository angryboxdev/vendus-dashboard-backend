import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Leituras para a conciliação bancária (módulo bank-statements, F6b-4): só este módulo lê `recurring_occurrences` e `recurring_contracts`.
 * Contrato igual ao que o bank-statements usava (o SQL veio de lá, sem alterações).
 */
export interface OccurrenceBankMatchDto {
  id: string;
  recurrenceId: string;
  recurrenceName: string;
  supplierId: string | null;
  supplierName: string;
  period: string;          // YYYY-MM
  estimatedAmountCents: number;
  realAmountCents: number | null;
  effectiveAmountCents: number; // realAmountCents ?? estimatedAmountCents
  dueDate: string;         // YYYY-MM-DD
  status: string;          // forecast | awaiting_invoice | paid | cancelled
  /** Classificação da recorrência-mãe — usada para auto-preencher o drawer "Justificar despesa → Contrato/Recorrência" (só campos ainda vazios, nunca sobrescreve edição manual). */
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
  /**
   * A que mês se refere um pagamento (da recorrência): 0 = o próprio mês, -1 = o mês anterior (salário
   * de setembro pago em outubro). Sem valor = 0.
   */
  paymentPeriodOffset?: 0 | -1;
}

export interface OccurrenceBankMatchReadPort {
  /**
   * Full-text search: filters by supplier name / recurrence name substring (q),
   * optionally limited to a date window around dueDate.
   * Excludes cancelled occurrences and those already linked to an invoice.
   */
  search(
    organizationId: OrganizationId,
    opts: {
      q?: string;
      dateFrom?: string; // YYYY-MM-DD
      dateTo?: string;   // YYYY-MM-DD
      /** Quando presente, ordena os resultados pela proximidade a esta data (sempre — nunca restringe/exclui). Normalmente a bookingDate do movimento bancário. */
      referenceDate?: string; // YYYY-MM-DD
      limit?: number;
    }
  ): Promise<OccurrenceBankMatchDto[]>;

  /** Returns occurrences by their IDs regardless of status — used when displaying saved links. */
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<OccurrenceBankMatchDto[]>;
}
