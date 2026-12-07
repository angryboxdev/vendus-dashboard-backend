import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface OccurrenceForecast {
  /** AAAA-MM. */
  period: string;
  /** AAAA-MM-DD. */
  dueDate: string;
  amountCents: number;
}

export interface SetOccurrenceForecastsCommand {
  organizationId: OrganizationId;
  recurrenceId: string;
  /** Meses a prever: cria a ocorrência se faltar; se existir e estiver em previsão, atualiza o valor. */
  forecasts: OccurrenceForecast[];
  /** Só se criam ocorrências até este mês (AAAA-MM); depois, só se atualizam as que já existem. Omitido = cria todas. */
  createUntilPeriod?: string;
  /** Novo valor previsto da recorrência (o que o gerador mensal usa nos meses seguintes). */
  recurrenceEstimateCents?: number;
}

/** Para o módulo loans: valor previsto de cada mês de uma prestação que muda (plano do empréstimo). */
export interface SetOccurrenceForecastsPort {
  execute(command: SetOccurrenceForecastsCommand): Promise<void>;
}
