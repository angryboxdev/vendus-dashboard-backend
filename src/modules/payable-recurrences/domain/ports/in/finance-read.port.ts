import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Ocorrência vista pelo Fluxo de caixa / DRE: fatura, categoria do contrato, mês e nome. */
export interface OccurrenceFinanceDto {
  id: string;
  invoiceId: string | null;
  /** Centro de custo e categoria do contrato (null sem contrato). */
  groupId: string | null;
  categoryId: string | null;
  /** Mês a que respeita, YYYY-MM. */
  period: string | null;
  /** Nome do contrato. */
  label: string | null;
  recurrenceId: string;
}

/**
 * Leitura das ocorrências para o módulo cash-flow (F6b-3): só este módulo lê `recurring_occurrences`
 * e `recurring_contracts`.
 */
export interface OccurrenceFinanceReadPort {
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<OccurrenceFinanceDto[]>;
}
