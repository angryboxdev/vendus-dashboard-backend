import { RecurrenceOccurrence } from "../../domain/entities/recurrence-occurrence.js";
import { RecurrenceNotFoundError } from "../../domain/errors.js";
import type { SetOccurrenceForecastsCommand, SetOccurrenceForecastsPort } from "../../domain/ports/in/occurrence-forecast.ports.js";
import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { RecurrenceRepositoryPort } from "../../domain/ports/out/recurrence-repository.port.js";

/**
 * Previsto mês a mês vindo de fora (plano de um empréstimo): cria as ocorrências em falta e atualiza as
 * que ainda estão em previsão. Ocorrências com fatura, pagas ou canceladas nunca mudam.
 */
export class SetOccurrenceForecastsUseCase implements SetOccurrenceForecastsPort {
  constructor(
    private readonly recurrenceRepo: RecurrenceRepositoryPort,
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
  ) {}

  async execute(command: SetOccurrenceForecastsCommand): Promise<void> {
    const { organizationId, recurrenceId } = command;
    let recurrence = await this.recurrenceRepo.findById(organizationId, recurrenceId);
    if (!recurrence) throw new RecurrenceNotFoundError(recurrenceId);
    if (command.recurrenceEstimateCents !== undefined && command.recurrenceEstimateCents !== recurrence.estimatedAmountCents && recurrence.status !== "closed") {
      recurrence = recurrence.update({ estimatedAmountCents: command.recurrenceEstimateCents });
      await this.recurrenceRepo.update(organizationId, recurrence);
    }
    if (recurrence.status !== "active") return;
    for (const f of command.forecasts) {
      const existing = await this.occurrenceRepo.findByRecurrenceAndPeriod(organizationId, recurrenceId, f.period);
      if (existing) {
        const next = existing.reestimate(f.amountCents);
        if (next !== existing) await this.occurrenceRepo.update(organizationId, next);
        continue;
      }
      if (command.createUntilPeriod && f.period > command.createUntilPeriod) continue;
      await this.occurrenceRepo.save(
        organizationId,
        RecurrenceOccurrence.create({ recurrenceId, period: f.period, estimatedAmountCents: f.amountCents, dueDate: new Date(`${f.dueDate}T00:00:00.000Z`), requireInvoice: recurrence.requireInvoice }),
      );
    }
  }
}
