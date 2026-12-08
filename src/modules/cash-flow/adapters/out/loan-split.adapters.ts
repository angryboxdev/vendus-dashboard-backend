import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { LoanSplitsPort } from "../../../loans/domain/ports/in/loan.ports.js";
import type { ExpenseReferences, ExpenseSources } from "../../domain/entities/cash-flow.js";
import type { BankMovementReadPort, StoredBankCredit, StoredBankDebit } from "../../domain/ports/out/bank-movement-read.port.js";
import type { ExpenseSourceReadPort } from "../../domain/ports/out/expense-source-read.port.js";
import type { LoanCharge, LoanSplitReadPort, LoanSplitRequest, LoanSplitShare } from "../../domain/ports/out/loan-split-read.port.js";

/** Pela porta do módulo loans (D10). */
export class LoansSplitReadAdapter implements LoanSplitReadPort {
  constructor(private readonly loans: LoanSplitsPort) {}

  async splits(organizationId: OrganizationId, requests: LoanSplitRequest[]): Promise<Map<string, LoanSplitShare[]>> {
    const m = await this.loans.splits(organizationId, requests);
    return new Map([...m.entries()].map(([k, shares]) => [k, shares.map(({ groupId, categoryId, cents }) => ({ groupId, categoryId, cents }))]));
  }

  openingCharges(organizationId: OrganizationId, from: string, to: string): Promise<LoanCharge[]> {
    return this.loans.openingCharges(organizationId, from, to);
  }
}

/**
 * Fontes + repartição das prestações de empréstimos: cada débito ligado a uma ocorrência de uma recorrência
 * que é de um empréstimo fica com a repartição do plano (capital / encargos), calculada sobre o débito real.
 */
export class LoanAwareExpenseSourceRead implements ExpenseSourceReadPort {
  constructor(private readonly base: ExpenseSourceReadPort, private readonly loans: LoanSplitReadPort) {}

  async load(organizationId: OrganizationId, refs: ExpenseReferences): Promise<ExpenseSources> {
    const sources = await this.base.load(organizationId, refs);
    const requests: LoanSplitRequest[] = [];
    for (const d of refs.occurrenceDebits ?? []) {
      const occ = sources.occurrences.get(d.occurrenceId);
      if (occ?.recurrenceId && occ.period) requests.push({ key: d.movementId, recurrenceId: occ.recurrenceId, period: occ.period, debitCents: d.amountCents });
    }
    if (requests.length === 0) return sources;
    const loanSplits = await this.loans.splits(organizationId, requests);
    return loanSplits.size > 0 ? { ...sources, loanSplits } : sources;
  }
}

/**
 * Só para a DRE: os encargos da contratação de um empréstimo (comissão e imposto do selo, descontados no
 * crédito do desembolso) entram como uma saída na data da contratação, já com a categoria dos encargos.
 * O fluxo de caixa não usa isto — esse dinheiro nunca saiu do banco.
 */
export class LoanChargesBankMovementRead implements BankMovementReadPort {
  constructor(private readonly base: BankMovementReadPort, private readonly loans: LoanSplitReadPort) {}

  async listDebits(organizationId: OrganizationId, from: string, to: string): Promise<StoredBankDebit[]> {
    const [debits, charges] = await Promise.all([this.base.listDebits(organizationId, from, to), this.loans.openingCharges(organizationId, from, to)]);
    return [
      ...debits,
      ...charges.map((c, i) => ({
        id: `loan-charges-${c.date}-${i}`,
        date: c.date,
        amountCents: c.cents,
        reconciliationStatus: "justificado",
        justificationType: "recibo_comprovativo",
        matchedEntityType: null,
        matchedEntityId: null,
        groupId: c.groupId,
        categoryId: c.categoryId,
        vatRate: 0,
        vatIncluded: true,
        links: [],
        description: c.label,
      })),
    ];
  }

  listCredits(organizationId: OrganizationId, from: string, to: string): Promise<StoredBankCredit[]> {
    return this.base.listCredits(organizationId, from, to);
  }
}
