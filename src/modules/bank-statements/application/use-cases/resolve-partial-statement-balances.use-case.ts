import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ResolvePartialStatementBalancesPort } from "../../domain/ports/in/bank-statement.ports.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";
import type { BankStatementImportRepositoryPort } from "../../domain/ports/out/bank-statement-import-repository.port.js";
import { openingBalanceBefore } from "../../domain/services/partial-statement.service.js";

/** Até onde se olha para trás à procura do extrato anterior (os movimentos entre ele e o ficheiro contam). */
const LOOKBACK_DAYS = 120;

export class ResolvePartialStatementBalancesUseCase implements ResolvePartialStatementBalancesPort {
  constructor(
    private readonly statementRepo: Pick<BankStatementImportRepositoryPort, "findAll">,
    private readonly movementRepo: Pick<BankMovementRepositoryPort, "findByAccountAndPeriod">,
  ) {}

  async execute(
    organizationId: OrganizationId,
    bankAccountId: string,
    movements: { bookingDate: Date; amount: number; movementType: "debit" | "credit" }[],
  ): Promise<{ openingBalance: number; closingBalance: number } | null> {
    if (movements.length === 0) return null;
    const firstDay = new Date(Math.min(...movements.map((m) => m.bookingDate.getTime())));
    const statements = await this.statementRepo.findAll(organizationId, { bankAccountId });
    const from = new Date(firstDay.getTime() - LOOKBACK_DAYS * 86_400_000);
    const stored = await this.movementRepo.findByAccountAndPeriod(organizationId, bankAccountId, from, firstDay);
    const opening = openingBalanceBefore(firstDay, statements, stored);
    if (opening === null) return null;
    const net = movements.reduce((s, m) => s + (m.movementType === "credit" ? m.amount : -m.amount), 0);
    return { openingBalance: opening, closingBalance: opening + net };
  }
}
