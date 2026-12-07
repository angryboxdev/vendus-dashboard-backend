import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { MovementType } from "../../entities/bank-movement.js";

export interface AccountMovementDTO {
  id: string;
  /** AAAA-MM-DD (data do movimento). */
  date: string;
  amountCents: number;
  movementType: MovementType;
  description: string;
}

export interface ListAccountMovementsQuery {
  organizationId: OrganizationId;
  bankAccountId: string;
  /** AAAA-MM-DD, inclusivo. */
  from: string;
  to: string;
}

/** Para outros módulos (ex.: loans): os movimentos de uma conta num intervalo, só leitura. */
export interface ListAccountMovementsPort {
  execute(query: ListAccountMovementsQuery): Promise<AccountMovementDTO[]>;
}
