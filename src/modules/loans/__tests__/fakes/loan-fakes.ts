import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { Loan } from "../../domain/entities/loan.js";
import type { AccountDebitsReadPort, LoanCategoriesPort, LoanRepositoryPort, RecurrenceInput, RecurrenceProvisionPort, RuleInput } from "../../domain/ports/out/loan.ports.js";
import type { BankDebit } from "../../domain/services/installment-split.service.js";

export class FakeLoanRepository implements LoanRepositoryPort {
  readonly rows = new Map<string, { org: OrganizationId; loan: Loan }>();
  async save(org: OrganizationId, loan: Loan) { this.rows.set(loan.id, { org, loan }); }
  async update(org: OrganizationId, loan: Loan) { this.rows.set(loan.id, { org, loan }); }
  async findById(org: OrganizationId, id: string) { const r = this.rows.get(id); return r && r.org === org ? r.loan : null; }
  async findAll(org: OrganizationId) { return [...this.rows.values()].filter((r) => r.org === org).map((r) => r.loan); }
  async findByRecurrenceIds(org: OrganizationId, ids: string[]) { return (await this.findAll(org)).filter((l) => l.props.recurrenceId && ids.includes(l.props.recurrenceId)); }
}

/** Movimentos fictícios de uma conta: débitos (prestações) e créditos (desembolso). */
export class FakeAccountDebits implements AccountDebitsReadPort {
  constructor(private readonly debits: (BankDebit & { account: string; description: string })[] = [], private readonly credits: (BankDebit & { account: string })[] = []) {}
  async findDebits(_org: OrganizationId, q: { bankAccountId: string; descriptionContains: string; from: string; to: string }) {
    return this.debits.filter((d) => d.account === q.bankAccountId && d.description.includes(q.descriptionContains) && d.date >= q.from && d.date <= q.to);
  }
  async findDisbursement(_org: OrganizationId, q: { bankAccountId: string; amountCents: number; from: string; to: string }) {
    return this.credits.find((c) => c.account === q.bankAccountId && c.amountCents === q.amountCents && c.date >= q.from && c.date <= q.to) ?? null;
  }
}

export class FakeRecurrenceProvision implements RecurrenceProvisionPort {
  readonly recurrences: RecurrenceInput[] = [];
  readonly rules: RuleInput[] = [];
  readonly forecasts = new Map<string, { period: string; dueDate: string; amountCents: number }[]>();
  readonly estimates = new Map<string, number>();
  async ensureRecurrence(_org: OrganizationId, input: RecurrenceInput) { this.recurrences.push(input); return input.existingId ?? `rec-${this.recurrences.length}`; }
  readonly createUntil = new Map<string, string>();
  async setForecasts(_org: OrganizationId, id: string, input: { forecasts: { period: string; dueDate: string; amountCents: number }[]; createUntilPeriod: string; recurrenceEstimateCents: number }) { this.forecasts.set(id, input.forecasts); this.createUntil.set(id, input.createUntilPeriod); this.estimates.set(id, input.recurrenceEstimateCents); }
  async ensureRule(_org: OrganizationId, input: RuleInput) { this.rules.push(input); return input.existingId ?? `rule-${this.rules.length}`; }
}

export class FakeLoanCategories implements LoanCategoriesPort {
  calls = 0;
  async ensure() { this.calls++; return { capital: { groupId: "g-fdr", categoryId: "c-emprestimos" }, costs: { groupId: "g-adm", categoryId: "c-encargos" } }; }
}
