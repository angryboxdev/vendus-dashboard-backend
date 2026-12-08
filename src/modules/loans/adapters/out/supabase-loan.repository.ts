import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import { Loan } from "../../domain/entities/loan.js";
import { LoanTerms } from "../../domain/entities/loan-terms.js";
import type { LoanRepositoryPort } from "../../domain/ports/out/loan.ports.js";
import type { RateChange } from "../../domain/services/loan-schedule.service.js";

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0);
const date = (v: unknown): string => String(v).slice(0, 10);

function toRow(loan: Loan): Row {
  const p = loan.props;
  const t = p.terms.props;
  return {
    id: p.id,
    name: p.name,
    bank_name: p.bankName,
    product: p.product,
    reference: p.reference,
    bank_account_id: p.bankAccountId,
    debit_description: p.debitDescription,
    principal_cents: t.principalCents,
    rate_kind: t.rateKind,
    fixed_spread_pct: t.fixedSpreadPct,
    index_name: t.indexName,
    index_pct: t.indexPct,
    tan_pct: t.tanPct,
    grace_months: t.graceMonths,
    amortization_months: t.amortizationMonths,
    modality: t.modality,
    contract_date: t.contractDate,
    first_due_date: t.firstDueDate,
    due_day: t.dueDay,
    opening_fee_pct: t.openingFeePct,
    opening_fee_min_cents: t.openingFeeMinCents,
    monitoring_fee_pct: t.monitoringFeePct,
    monitoring_fee_min_cents: t.monitoringFeeMinCents,
    processing_fee_cents: t.processingFeeCents,
    stamp_credit_pct: t.stampCreditPct,
    stamp_fees_pct: t.stampFeesPct,
    recurrence_id: p.recurrenceId,
    rule_id: p.ruleId,
    disbursement_movement_id: p.disbursementMovementId,
    contract_path: p.contractPath,
    capital_group_id: p.capitalCategory.groupId,
    capital_category_id: p.capitalCategory.categoryId,
    costs_group_id: p.costsCategory.groupId,
    costs_category_id: p.costsCategory.categoryId,
    status: p.status,
    created_at: p.createdAt.toISOString(),
    updated_at: p.updatedAt.toISOString(),
  };
}

function fromRow(r: Row, rateChanges: RateChange[]): Loan {
  return Loan.restore({
    id: String(r.id),
    name: String(r.name),
    bankName: String(r.bank_name),
    product: (r.product as string | null) ?? null,
    reference: (r.reference as string | null) ?? null,
    bankAccountId: String(r.bank_account_id),
    debitDescription: String(r.debit_description),
    terms: LoanTerms.create({
      principalCents: num(r.principal_cents),
      rateKind: r.rate_kind === "fixed" ? "fixed" : "variable",
      fixedSpreadPct: r.fixed_spread_pct == null ? null : num(r.fixed_spread_pct),
      indexName: (r.index_name as string | null) ?? null,
      indexPct: r.index_pct == null ? null : num(r.index_pct),
      tanPct: num(r.tan_pct),
      graceMonths: num(r.grace_months),
      amortizationMonths: num(r.amortization_months),
      modality: r.modality === "annuity" ? "annuity" : "equal_capital",
      contractDate: date(r.contract_date),
      firstDueDate: date(r.first_due_date),
      dueDay: num(r.due_day),
      openingFeePct: num(r.opening_fee_pct),
      openingFeeMinCents: num(r.opening_fee_min_cents),
      monitoringFeePct: num(r.monitoring_fee_pct),
      monitoringFeeMinCents: num(r.monitoring_fee_min_cents),
      processingFeeCents: num(r.processing_fee_cents),
      stampCreditPct: num(r.stamp_credit_pct),
      stampFeesPct: num(r.stamp_fees_pct),
    }),
    rateChanges,
    recurrenceId: (r.recurrence_id as string | null) ?? null,
    ruleId: (r.rule_id as string | null) ?? null,
    disbursementMovementId: (r.disbursement_movement_id as string | null) ?? null,
    contractPath: (r.contract_path as string | null) ?? null,
    capitalCategory: { groupId: String(r.capital_group_id), categoryId: String(r.capital_category_id) },
    costsCategory: { groupId: String(r.costs_group_id), categoryId: String(r.costs_category_id) },
    status: r.status === "closed" ? "closed" : "active",
    createdAt: new Date(String(r.created_at)),
    updatedAt: new Date(String(r.updated_at)),
  });
}

/** Empréstimos e mudanças de TAN (tabelas `loans` e `loan_rate_changes`). O plano calcula-se na leitura. */
export class SupabaseLoanRepository implements LoanRepositoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async save(organizationId: OrganizationId, loan: Loan): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("loans").insert(toRow(loan));
    if (error) throw new Error(error.message);
    await this.writeRateChanges(organizationId, loan);
  }

  async update(organizationId: OrganizationId, loan: Loan): Promise<void> {
    const { id, created_at: _created, ...rest } = toRow(loan);
    const { error } = await this.scopedQuery(organizationId).table("loans").update(rest).eq("id", id as string);
    if (error) throw new Error(error.message);
    await this.writeRateChanges(organizationId, loan);
  }

  async findById(organizationId: OrganizationId, id: string): Promise<Loan | null> {
    const { data, error } = await this.scopedQuery(organizationId).table("loans").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return (await this.hydrate(organizationId, [data as unknown as Row]))[0] ?? null;
  }

  async findAll(organizationId: OrganizationId): Promise<Loan[]> {
    const { data, error } = await this.scopedQuery(organizationId).table("loans").select("*").order("contract_date", { ascending: true });
    if (error) throw new Error(error.message);
    return this.hydrate(organizationId, (data ?? []) as unknown as Row[]);
  }

  async findByRecurrenceIds(organizationId: OrganizationId, recurrenceIds: string[]): Promise<Loan[]> {
    if (recurrenceIds.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId).table("loans").select("*").in("recurrence_id", recurrenceIds);
    if (error) throw new Error(error.message);
    return this.hydrate(organizationId, (data ?? []) as unknown as Row[]);
  }

  private async hydrate(organizationId: OrganizationId, rows: Row[]): Promise<Loan[]> {
    if (rows.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("loan_rate_changes")
      .select("loan_id, effective_from, tan_pct")
      .in("loan_id", rows.map((r) => String(r.id)));
    if (error) throw new Error(error.message);
    const byLoan = new Map<string, RateChange[]>();
    for (const c of (data ?? []) as unknown as Row[]) {
      const list = byLoan.get(String(c.loan_id)) ?? [];
      list.push({ effectiveFrom: date(c.effective_from), tanPct: num(c.tan_pct) });
      byLoan.set(String(c.loan_id), list);
    }
    return rows.map((r) => fromRow(r, (byLoan.get(String(r.id)) ?? []).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))));
  }

  /** As mudanças de TAN são o histórico do empréstimo: substituem-se as do empréstimo pelas atuais. */
  private async writeRateChanges(organizationId: OrganizationId, loan: Loan): Promise<void> {
    const q = this.scopedQuery(organizationId);
    const { error: delError } = await q.table("loan_rate_changes").delete().eq("loan_id", loan.id);
    if (delError) throw new Error(delError.message);
    if (loan.props.rateChanges.length === 0) return;
    const { error } = await q
      .table("loan_rate_changes")
      .insert(loan.props.rateChanges.map((c) => ({ loan_id: loan.id, effective_from: c.effectiveFrom, tan_pct: c.tanPct })));
    if (error) throw new Error(error.message);
  }
}
