import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { CategoryRef, Loan } from "../../entities/loan.js";
import type { BankDebit } from "../../services/installment-split.service.js";

export interface LoanRepositoryPort {
  save(organizationId: OrganizationId, loan: Loan): Promise<void>;
  update(organizationId: OrganizationId, loan: Loan): Promise<void>;
  findById(organizationId: OrganizationId, id: string): Promise<Loan | null>;
  findAll(organizationId: OrganizationId): Promise<Loan[]>;
  findByRecurrenceIds(organizationId: OrganizationId, recurrenceIds: string[]): Promise<Loan[]>;
}

/** Movimentos da conta à ordem (módulo bank-statements). */
export interface AccountDebitsReadPort {
  /** Débitos da conta cujo descritivo contém o texto, no intervalo (AAAA-MM-DD, inclusivo). */
  findDebits(organizationId: OrganizationId, query: { bankAccountId: string; descriptionContains: string; from: string; to: string }): Promise<BankDebit[]>;
  /** O crédito do desembolso: entrada com este valor na conta, até 10 dias depois da contratação. */
  findDisbursement(organizationId: OrganizationId, query: { bankAccountId: string; amountCents: number; from: string; to: string }): Promise<BankDebit | null>;
}

export interface RecurrenceInput {
  /** Recorrência já existente a adotar (não se cria outra). */
  existingId: string | null;
  name: string;
  supplierName: string;
  dayOfMonth: number;
  /** AAAA-MM-DD (1.º dia do mês da 1.ª prestação). */
  startDate: string;
  estimatedAmountCents: number;
  costsCategory: CategoryRef;
  notes: string;
}

export interface RuleInput {
  existingId: string | null;
  name: string;
  bankAccountId: string;
  descriptionContains: string;
  recurrenceId: string;
}

/** Recorrência «Prestação» e o seu movimento recorrente (payable-recurrences + bank-statements). */
export interface RecurrenceProvisionPort {
  ensureRecurrence(organizationId: OrganizationId, input: RecurrenceInput): Promise<string>;
  /**
   * Valor previsto dos próximos meses (AAAA-MM): cria as ocorrências em falta e atualiza as que estão em
   * previsão; o previsto da recorrência passa a ser `recurrenceEstimateCents` (o gerador mensal usa-o).
   */
  setForecasts(organizationId: OrganizationId, recurrenceId: string, input: { forecasts: { period: string; dueDate: string; amountCents: number }[]; createUntilPeriod: string; recurrenceEstimateCents: number }): Promise<void>;
  ensureRule(organizationId: OrganizationId, input: RuleInput): Promise<string>;
}

/** Categorias do empréstimo (financial-base): por código, criada a dos encargos se faltar. */
export interface LoanCategoriesPort {
  ensure(organizationId: OrganizationId): Promise<{ capital: CategoryRef; costs: CategoryRef }>;
}
