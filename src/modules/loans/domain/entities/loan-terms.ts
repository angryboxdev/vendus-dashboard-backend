import { InvalidLoanTermsError } from "../errors.js";

export type RateKind = "fixed" | "variable";
/** `equal_capital`: capital igual em cada prestação + juros; `annuity`: prestação constante (método francês). */
export type RepaymentModality = "equal_capital" | "annuity";

export interface LoanTermsProps {
  principalCents: number;
  rateKind: RateKind;
  /** Componente fixa (spread) em % ao ano — só informativa no cálculo; manda a TAN. */
  fixedSpreadPct: number | null;
  /** Indexante (ex.: «Euribor 12m») e o seu valor na contratação, em %. */
  indexName: string | null;
  indexPct: number | null;
  /** TAN na contratação, em % ao ano. */
  tanPct: number;
  graceMonths: number;
  amortizationMonths: number;
  modality: RepaymentModality;
  /** AAAA-MM-DD. */
  contractDate: string;
  /** Vencimento da 1.ª prestação (juros, se houver carência), AAAA-MM-DD. */
  firstDueDate: string;
  /** Dia do mês do vencimento (1–31). */
  dueDay: number;
  openingFeePct: number;
  openingFeeMinCents: number;
  monitoringFeePct: number;
  monitoringFeeMinCents: number;
  processingFeeCents: number;
  /** Imposto do selo sobre o crédito (utilização), em %. */
  stampCreditPct: number;
  /** Imposto do selo sobre juros e comissões, em %. */
  stampFeesPct: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Condições do contrato (as «Condições Particulares»): o que o plano precisa para ser calculado. */
export class LoanTerms {
  private constructor(readonly props: Readonly<LoanTermsProps>) {}

  static create(props: LoanTermsProps): LoanTerms {
    const fail = (msg: string): never => {
      throw new InvalidLoanTermsError(msg);
    };
    if (!Number.isInteger(props.principalCents) || props.principalCents <= 0) fail("O montante tem de ser positivo.");
    if (!(props.tanPct >= 0) || props.tanPct > 100) fail("A TAN tem de estar entre 0 % e 100 %.");
    if (!Number.isInteger(props.graceMonths) || props.graceMonths < 0) fail("A carência não pode ser negativa.");
    if (!Number.isInteger(props.amortizationMonths) || props.amortizationMonths < 1) fail("O prazo de amortização tem de ter pelo menos 1 mês.");
    if (!Number.isInteger(props.dueDay) || props.dueDay < 1 || props.dueDay > 31) fail("O dia de vencimento tem de estar entre 1 e 31.");
    if (!ISO_DATE.test(props.contractDate) || !ISO_DATE.test(props.firstDueDate)) fail("Datas no formato AAAA-MM-DD.");
    if (props.firstDueDate <= props.contractDate) fail("A 1.ª prestação tem de vencer depois da contratação.");
    for (const k of ["openingFeePct", "openingFeeMinCents", "monitoringFeePct", "monitoringFeeMinCents", "processingFeeCents", "stampCreditPct", "stampFeesPct"] as const) {
      if (!(props[k] >= 0)) fail(`Valor inválido em ${k}.`);
    }
    return new LoanTerms({ ...props });
  }

  get installmentsCount(): number {
    return this.props.graceMonths + this.props.amortizationMonths;
  }
}
