import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface LoanSplitRequest {
  /** Id do movimento (débito da prestação). */
  key: string;
  recurrenceId: string;
  /** Mês da ocorrência, AAAA-MM. */
  period: string;
  debitCents: number;
}

export interface LoanSplitShare {
  groupId: string;
  categoryId: string;
  cents: number;
}

export interface LoanCharge {
  /** AAAA-MM-DD. */
  date: string;
  cents: number;
  groupId: string;
  categoryId: string;
  label: string;
}

/** Empréstimos (módulo loans): repartição das prestações e encargos da contratação. */
export interface LoanSplitReadPort {
  splits(organizationId: OrganizationId, requests: LoanSplitRequest[]): Promise<Map<string, LoanSplitShare[]>>;
  openingCharges(organizationId: OrganizationId, from: string, to: string): Promise<LoanCharge[]>;
}
