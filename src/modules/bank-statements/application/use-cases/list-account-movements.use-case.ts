import type { AccountMovementDTO, ListAccountMovementsPort, ListAccountMovementsQuery } from "../../domain/ports/in/account-movements.ports.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";

export class ListAccountMovementsUseCase implements ListAccountMovementsPort {
  constructor(private readonly movementRepo: Pick<BankMovementRepositoryPort, "findByAccountAndPeriod">) {}

  async execute(query: ListAccountMovementsQuery): Promise<AccountMovementDTO[]> {
    const movements = await this.movementRepo.findByAccountAndPeriod(
      query.organizationId,
      query.bankAccountId,
      new Date(`${query.from}T00:00:00.000Z`),
      new Date(`${query.to}T23:59:59.999Z`),
    );
    return movements.map((m) => ({ id: m.id, date: m.bookingDate.toISOString().slice(0, 10), amountCents: m.amount, movementType: m.movementType, description: m.description }));
  }
}
