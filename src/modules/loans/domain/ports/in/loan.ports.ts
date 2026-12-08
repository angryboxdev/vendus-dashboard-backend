import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { LoanTermsProps } from "../../entities/loan-terms.js";
import type { OpeningCharges, RateChange } from "../../services/loan-schedule.service.js";
import type { InstallmentView, LoanSummary } from "../../services/loan-summary.service.js";
import type { BankDebit } from "../../services/installment-split.service.js";

export interface LoanIdentity {
  name: string;
  bankName: string;
  product: string | null;
  reference: string | null;
  bankAccountId: string;
  debitDescription: string;
}

// ── Pré-visualizar (3.º passo da gaveta) ─────────────────────────────────────

export interface PreviewLoanCommand {
  organizationId: OrganizationId;
  bankAccountId: string;
  debitDescription: string;
  terms: LoanTermsProps;
}

export interface LoanPreview {
  opening: OpeningCharges;
  installments: InstallmentView[];
  /** Prestações já vencidas com débito no extrato / sem débito / com diferença. */
  check: { matched: number; diff: number; missing: number };
  disbursement: BankDebit | null;
  summary: LoanSummary;
}

export interface PreviewLoanPort {
  execute(command: PreviewLoanCommand): Promise<LoanPreview>;
}

// ── Criar ─────────────────────────────────────────────────────────────────────

export interface CreateLoanCommand extends LoanIdentity {
  organizationId: OrganizationId;
  terms: LoanTermsProps;
  /** Adotar uma recorrência / um movimento recorrente que já existam (ex.: criados à mão). */
  adoptRecurrenceId?: string | null | undefined;
  adoptRuleId?: string | null | undefined;
}

export interface CreateLoanPort {
  execute(command: CreateLoanCommand): Promise<{ id: string }>;
}

// ── Ler ───────────────────────────────────────────────────────────────────────

export interface LoanListItem extends LoanIdentity {
  id: string;
  /** Recorrência «Prestação» do empréstimo (o ecrã das Recorrências abre o empréstimo a partir dela). */
  recurrenceId: string | null;
  principalCents: number;
  debtCents: number;
  next: { dueDate: string; amountCents: number } | null;
  endDate: string;
  paidPct: number;
  divergentCount: number;
}

export interface LoanDetail extends LoanIdentity {
  id: string;
  terms: LoanTermsProps;
  rateChanges: RateChange[];
  recurrenceId: string | null;
  ruleId: string | null;
  disbursementMovementId: string | null;
  opening: OpeningCharges;
  installments: InstallmentView[];
  summary: LoanSummary;
}

export interface ListLoansPort {
  execute(organizationId: OrganizationId): Promise<LoanListItem[]>;
}

export interface GetLoanPort {
  execute(organizationId: OrganizationId, id: string): Promise<LoanDetail | null>;
}

// ── Corrigir condições / nova taxa ───────────────────────────────────────────

export interface UpdateLoanCommand {
  organizationId: OrganizationId;
  id: string;
  identity?: { name?: string | undefined; product?: string | null | undefined; reference?: string | null | undefined; debitDescription?: string | undefined } | undefined;
  terms?: LoanTermsProps | undefined;
  rateChange?: RateChange | undefined;
}

export interface UpdateLoanPort {
  execute(command: UpdateLoanCommand): Promise<void>;
}

// ── Repartição para o fluxo de caixa / DRE (cash-flow) ───────────────────────

export interface InstallmentSplitRequest {
  /** Chave do chamador (ex.: id do movimento). */
  key: string;
  recurrenceId: string;
  /** Mês da ocorrência (AAAA-MM). */
  period: string;
  debitCents: number;
}

export interface SplitShare {
  groupId: string;
  categoryId: string;
  cents: number;
  part: "capital" | "costs";
}

export interface LoanCharge {
  date: string;
  cents: number;
  groupId: string;
  categoryId: string;
  label: string;
}

export interface LoanSplitsPort {
  /** Repartição dos débitos de prestações (só para recorrências que são de empréstimos). */
  splits(organizationId: OrganizationId, requests: InstallmentSplitRequest[]): Promise<Map<string, SplitShare[]>>;
  /** Encargos da contratação no intervalo (custo financeiro do mês do desembolso). */
  openingCharges(organizationId: OrganizationId, from: string, to: string): Promise<LoanCharge[]>;
}
