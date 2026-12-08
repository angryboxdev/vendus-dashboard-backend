import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ListAccountMovementsPort } from "../../../bank-statements/domain/ports/in/account-movements.ports.js";
import type { CreateReconciliationRulePort } from "../../../bank-statements/domain/ports/in/bank-statement.ports.js";
import type { CreateRecurrencePort } from "../../../payable-recurrences/domain/ports/in/recurrence.ports.js";
import type { SetOccurrenceForecastsPort } from "../../../payable-recurrences/domain/ports/in/occurrence-forecast.ports.js";
import type { CreateCostCenterCategoryPort, ListCostCenterCategoriesPort } from "../../../financial-base/domain/ports/in/cost-center-category.ports.js";
import type { CategoryRef } from "../../domain/entities/loan.js";
import type { AccountDebitsReadPort, LoanCategoriesPort, RecurrenceInput, RecurrenceProvisionPort, RuleInput } from "../../domain/ports/out/loan.ports.js";
import type { BankDebit } from "../../domain/services/installment-split.service.js";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/** Movimentos da conta à ordem, pela porta de leitura do bank-statements. */
export class BankStatementsAccountDebitsAdapter implements AccountDebitsReadPort {
  constructor(private readonly movements: ListAccountMovementsPort) {}

  async findDebits(organizationId: OrganizationId, q: { bankAccountId: string; descriptionContains: string; from: string; to: string }): Promise<BankDebit[]> {
    const text = norm(q.descriptionContains);
    const list = await this.movements.execute({ organizationId, bankAccountId: q.bankAccountId, from: q.from, to: q.to });
    return list.filter((m) => m.movementType === "debit" && norm(m.description).includes(text)).map((m) => ({ id: m.id, date: m.date, amountCents: m.amountCents }));
  }

  async findDisbursement(organizationId: OrganizationId, q: { bankAccountId: string; amountCents: number; from: string; to: string }): Promise<BankDebit | null> {
    const list = await this.movements.execute({ organizationId, bankAccountId: q.bankAccountId, from: q.from, to: q.to });
    const credit = list.find((m) => m.movementType === "credit" && m.amountCents === q.amountCents);
    return credit ? { id: credit.id, date: credit.date, amountCents: credit.amountCents } : null;
  }
}

/** Recorrência «Prestação» (payable-recurrences) e o seu movimento recorrente (bank-statements). */
export class RecurrenceProvisionAdapter implements RecurrenceProvisionPort {
  constructor(
    private readonly createRecurrence: CreateRecurrencePort,
    private readonly setOccurrenceForecasts: SetOccurrenceForecastsPort,
    private readonly createRule: CreateReconciliationRulePort,
  ) {}

  async ensureRecurrence(organizationId: OrganizationId, input: RecurrenceInput): Promise<string> {
    if (input.existingId) return input.existingId;
    const r = await this.createRecurrence.execute({
      organizationId,
      name: input.name,
      supplierName: input.supplierName,
      type: "fixed_contract",
      estimatedAmountCents: input.estimatedAmountCents,
      dayOfMonth: input.dayOfMonth,
      startDate: input.startDate,
      paymentMethod: "direct_debit",
      costCenterId: input.costsCategory.groupId,
      costCenterCategoryId: input.costsCategory.categoryId,
      requireInvoice: false,
      notes: input.notes,
    });
    return r.id;
  }

  async setForecasts(organizationId: OrganizationId, recurrenceId: string, input: { forecasts: { period: string; dueDate: string; amountCents: number }[]; createUntilPeriod: string; recurrenceEstimateCents: number }): Promise<void> {
    await this.setOccurrenceForecasts.execute({ organizationId, recurrenceId, forecasts: input.forecasts, createUntilPeriod: input.createUntilPeriod, recurrenceEstimateCents: input.recurrenceEstimateCents });
  }

  async ensureRule(organizationId: OrganizationId, input: RuleInput): Promise<string> {
    if (input.existingId) return input.existingId;
    // Sem categoria própria: a repartição de cada débito vem do plano do empréstimo (cash-flow).
    const rule = await this.createRule.execute({
      organizationId,
      name: input.name,
      descriptionContains: input.descriptionContains,
      movementType: "debit",
      bankAccountId: input.bankAccountId,
      amountCents: null,
      recurrenceId: input.recurrenceId,
      justificationType: "contrato_recorrencia",
      applyToExisting: true,
    });
    return rule.id;
  }
}

/** Código da categoria do capital (catálogo base: «Fora da DRE › Empréstimos / Financ.»). */
export const CAPITAL_CATEGORY_CODE = "FDR.04";
export const COSTS_CATEGORY_NAME = "Juros e encargos de financiamento";

/** Categorias do empréstimo (financial-base): capital pelo código; a dos encargos é criada se faltar. */
export class FinancialBaseLoanCategoriesAdapter implements LoanCategoriesPort {
  constructor(private readonly list: ListCostCenterCategoriesPort, private readonly create: CreateCostCenterCategoryPort) {}

  async ensure(organizationId: OrganizationId): Promise<{ capital: CategoryRef; costs: CategoryRef }> {
    const all = await this.list.execute({ organizationId });
    const capital = all.find((c) => c.code === CAPITAL_CATEGORY_CODE) ?? all.find((c) => /empr[eé]stimo/i.test(c.name) && c.code.startsWith("FDR"));
    if (!capital) throw new Error("Falta a categoria «Fora da DRE › Empréstimos / Financ.» (FDR.04) no catálogo.");
    let costs = all.find((c) => norm(c.name) === norm(COSTS_CATEGORY_NAME));
    if (!costs) {
      // No grupo «Administrativo & Financeiro» (o das taxas bancárias), com o próximo código ADM livre.
      const adm = all.filter((c) => /^ADM\.\d+$/.test(c.code));
      const groupId = adm[0]?.groupId ?? all.find((c) => c.financialType === "financial" && !c.code.startsWith("FDR"))?.groupId;
      if (!groupId) throw new Error("Não foi encontrado o grupo «Administrativo & Financeiro» para a categoria dos encargos.");
      const next = Math.max(0, ...adm.map((c) => Number(c.code.slice(4)))) + 1;
      costs = await this.create.execute({
        organizationId,
        groupId,
        code: `ADM.${String(next).padStart(2, "0")}`,
        name: COSTS_CATEGORY_NAME,
        financialType: "financial",
        affectsDre: true,
        affectsCashflow: true,
        affectsProfitability: false,
        vatDeductible: false,
      });
    }
    return { capital: { groupId: capital.groupId, categoryId: capital.id }, costs: { groupId: costs.groupId, categoryId: costs.id } };
  }
}
