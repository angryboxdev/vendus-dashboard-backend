import type { RecurrenceRepositoryPort } from "../../domain/ports/out/recurrence-repository.port.js";
import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { CloseRecurrencePort, CloseRecurrenceCommand, RecurrenceDTO } from "../../domain/ports/in/recurrence.ports.js";
import { RecurrenceNotFoundError } from "../../domain/errors.js";
import { toRecurrenceDTO } from "./shared.js";

/**
 * Encerra a recorrência e anula as ocorrências que vencem depois do encerramento e ainda não foram
 * pagas nem têm fatura (2026-12-10: uma recorrência encerrada continuava no calendário e em «A pagar»
 * com as previsões já geradas para os meses seguintes). As pagas e as com fatura ficam como estão.
 */
export class CloseRecurrenceUseCase implements CloseRecurrencePort {
  constructor(
    private readonly repo: RecurrenceRepositoryPort,
    private readonly occurrenceRepo: Pick<OccurrenceRepositoryPort, "findAll" | "update">,
  ) {}

  async execute(command: CloseRecurrenceCommand): Promise<RecurrenceDTO> {
    const recurrence = await this.repo.findById(command.organizationId, command.id);
    if (!recurrence) throw new RecurrenceNotFoundError(command.id);

    const closedAt = new Date(command.closedAt);
    const closed = recurrence.close(closedAt);
    await this.repo.update(command.organizationId, closed);

    if (Number.isNaN(closedAt.getTime())) return toRecurrenceDTO(closed);
    const closedDay = closedAt.toISOString().slice(0, 10);
    const occurrences = await this.occurrenceRepo.findAll(command.organizationId, { recurrenceId: command.id });
    for (const o of occurrences) {
      if (o.isOpenForInvoice() && o.dueDate.toISOString().slice(0, 10) > closedDay) {
        await this.occurrenceRepo.update(command.organizationId, o.cancel());
      }
    }
    return toRecurrenceDTO(closed);
  }
}
