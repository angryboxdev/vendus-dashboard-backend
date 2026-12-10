import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { CancelOccurrencePort, CancelOccurrenceCommand } from "../../domain/ports/in/occurrence.ports.js";
import { OccurrenceNotFoundError } from "../../domain/errors.js";

/**
 * Anula a ocorrência (fica `cancelled`). Antes apagava a linha: numa recorrência ativa a leitura
 * seguinte voltava a gerá-la e ela reaparecia no calendário (2026-12-10); e apagava também as pagas.
 * Uma paga não se anula (`OccurrenceInvalidTransitionError`).
 */
export class CancelOccurrenceUseCase implements CancelOccurrencePort {
  constructor(private readonly repo: OccurrenceRepositoryPort) {}

  async execute(command: CancelOccurrenceCommand): Promise<void> {
    const occurrence = await this.repo.findById(command.organizationId, command.id);
    if (!occurrence) throw new OccurrenceNotFoundError(command.id);
    if (occurrence.status === "cancelled") return;

    await this.repo.update(command.organizationId, occurrence.cancel());
  }
}
