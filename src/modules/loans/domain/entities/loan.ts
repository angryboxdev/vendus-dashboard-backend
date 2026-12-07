import { LoanTerms, type LoanTermsProps } from "./loan-terms.js";
import type { RateChange } from "../services/loan-schedule.service.js";

export type LoanStatus = "active" | "closed";

/** Categoria (centro de custo) para onde vai uma parte da prestação. */
export interface CategoryRef {
  groupId: string;
  categoryId: string;
}

export interface LoanProps {
  id: string;
  name: string;
  bankName: string;
  product: string | null;
  /** Referência/operação do banco. */
  reference: string | null;
  /** Conta à ordem onde a prestação é debitada (e o desembolso creditado). */
  bankAccountId: string;
  /** Texto do débito no extrato (ex.: «COBRANCA PRESTACAO»). */
  debitDescription: string;
  terms: LoanTerms;
  rateChanges: RateChange[];
  recurrenceId: string | null;
  ruleId: string | null;
  disbursementMovementId: string | null;
  contractPath: string | null;
  /** Capital → fora da DRE (Empréstimos). */
  capitalCategory: CategoryRef;
  /** Juros, comissões e imposto do selo → custo financeiro. */
  costsCategory: CategoryRef;
  status: LoanStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Um empréstimo: as condições do contrato e as ligações à recorrência, à regra e ao desembolso. */
export class Loan {
  private constructor(readonly props: Readonly<LoanProps>) {}

  static create(input: Omit<LoanProps, "id" | "status" | "createdAt" | "updatedAt" | "rateChanges"> & { rateChanges?: RateChange[] }): Loan {
    if (!input.name.trim()) throw new Error("O empréstimo precisa de um nome.");
    if (!input.debitDescription.trim()) throw new Error("Indique o texto do débito da prestação no extrato.");
    const now = new Date();
    return new Loan({ ...input, rateChanges: input.rateChanges ?? [], id: crypto.randomUUID(), status: "active", createdAt: now, updatedAt: now });
  }

  static restore(props: LoanProps): Loan {
    return new Loan(props);
  }

  get id(): string {
    return this.props.id;
  }

  /** Correção das condições (leitura errada, carta do banco): o plano recalcula-se. */
  withTerms(terms: LoanTermsProps, rateChanges: RateChange[] = this.props.rateChanges): Loan {
    return new Loan({ ...this.props, terms: LoanTerms.create(terms), rateChanges, updatedAt: new Date() });
  }

  /** Nova TAN a partir de uma data (só os meses seguintes mudam). */
  withRateChange(change: RateChange): Loan {
    const rest = this.props.rateChanges.filter((c) => c.effectiveFrom !== change.effectiveFrom);
    return new Loan({ ...this.props, rateChanges: [...rest, change].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)), updatedAt: new Date() });
  }

  withLinks(links: Partial<Pick<LoanProps, "recurrenceId" | "ruleId" | "disbursementMovementId" | "contractPath">>): Loan {
    return new Loan({ ...this.props, ...links, updatedAt: new Date() });
  }
}
