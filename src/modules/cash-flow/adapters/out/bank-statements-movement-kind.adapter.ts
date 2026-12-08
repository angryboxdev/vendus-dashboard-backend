import type { DescribeMovementPort } from "../../../bank-statements/domain/ports/in/describe-movement.port.js";
import type { MovementKindPort } from "../../domain/ports/out/movement-kind.port.js";

/** Bridges o `DescribeMovementPort` do módulo `bank-statements` (D10): o tipo sai das mesmas regras do extrato. */
export class BankStatementsMovementKindAdapter implements MovementKindPort {
  constructor(private readonly describeMovement: DescribeMovementPort) {}

  describe(
    description: string,
    movementType: "debit" | "credit",
  ): { kind: string; platform: string | null; restaurantSale: "card" | "cash" | null; onlineSale: boolean; label: string } {
    const n = this.describeMovement.describe(description, movementType);
    return { kind: n.kind, platform: n.platform ?? null, restaurantSale: n.restaurantSale ?? null, onlineSale: n.onlineSale === true, label: n.normalizedDescription };
  }
}
