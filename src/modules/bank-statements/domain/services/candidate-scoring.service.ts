import { normalizeBankDescription } from "../utils/bank-description.js";

/**
 * Pontuação de um documento (fatura / conta a pagar) como candidato a conciliar um movimento — pura, sem I/O.
 *
 * Confiança (0–1): valor (até 0,6, exato = 0,6), data — a mais próxima do movimento entre pagamento,
 * vencimento e emissão (≤ 7 dias +0,15; ≤ 30 dias +0,05) — e nome
 * (fornecedor aprendido em conciliações anteriores +0,35, senão nome do fornecedor na descrição +0,2).
 * Além da confiança devolve se o NOME e o VALOR batem: uma «sugestão» só é mostrada quando os dois
 * batem e a confiança é ≥ 70% (`isStrongSuggestion`, decisão do utilizador 2026-10-26: «abaixo de 70% não
 * interessa»; com nome e valor a bater a confiança já é ≥ 80%).
 */

const HINT_MATCH_BOOST = 0.35;
const SUPPLIER_NAME_BOOST = 0.2;
const EXACT_AMOUNT_CONFIDENCE = 0.6;
const DATE_CLOSE_BONUS = 0.15;
const DATE_NEAR_BONUS = 0.05;
const TOLERANCE_PCT = 0.02;

/** Candidatos abaixo disto nem entram na lista do painel. */
export const MIN_CANDIDATE_CONFIDENCE = 0.4;
/** Abaixo disto não é sugestão (separador «Sugestões», «Sugestões automáticas» do painel). */
export const SUGGESTION_MIN_CONFIDENCE = 0.7;
/** «Valor bate»: diferença até 1 € (igual à tolerância da conciliação). */
export const AMOUNT_MATCH_TOLERANCE_CENTS = 100;

/** Formas jurídicas e termos genéricos que não identificam o fornecedor. */
const NAME_STOP_WORDS = new Set([
  "lda", "limitada", "sa", "unipessoal", "unip", "ltda", "sl", "slu", "sociedade", "comercial", "comercio", "portugal",
  "portuguesa", "portugues", "servicos", "servico", "industria", "distribuicao", "distribuidora", "grupo", "cia",
  "companhia", "the", "and", "com", "www",
  // Setor/atividade: aparecem em fornecedores diferentes (2026-12-06 — «energia» casava Goldenergy com
  // Águas e Energia do Porto, «comunicacoes» casava qualquer operadora).
  "energia", "energy", "aguas", "agua", "seguros", "seguro", "comunicacoes", "telecomunicacoes", "gestao",
  "solucoes", "instituto", "nacional", "internacional", "alimentar", "alimentares",
  // Localidades: «Águas e Energia do Porto» casava com «MAKRO GAIA PORTO».
  "porto", "lisboa", "gaia", "vila", "nova", "braga", "coimbra", "norte", "sul", "centro",
  // Envelope do banco que às vezes fica no nome do fornecedor.
  "trf", "transf", "pagserv", "compra", "pagamento", "pagamentos", "debito", "direto", "mdb",
]);

/**
 * O nome do fornecedor aparece na descrição do banco: alguma palavra do nome com ≥ 3 letras (EDP, NOS, MEO
 * contam; formas jurídicas não) aparece como palavra inteira na descrição normalizada.
 */
export function supplierNameInDescription(supplierName: string, movementDesc: string): boolean {
  const desc = ` ${normalizeBankDescription(movementDesc)} `;
  return supplierName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !NAME_STOP_WORDS.has(w) && !/^\d+$/.test(w))
    .some((w) => desc.includes(` ${w} `));
}

/**
 * Uma fatura emitida mais de 1 dia DEPOIS do pagamento é implausível como «a» fatura deste pagamento
 * (o dia de margem cobre o cartão lançado na véspera). Medido 2026-12-06: com 3 dias, o débito NOS de
 * 21/09 ia para a fatura emitida a 24/09 (a do mês seguinte). Pagamentos adiantados continuam
 * sugeridos — só nunca com 1 clique.
 */
export const LATE_ISSUE_DAYS = 1;
/** Teto da confiança quando a sugestão não pode ser «segura» (o «Confirmar» de 1 clique só abaixo de 90%). */
export const NOT_SAFE_CAP = 0.85;
/** A partir daqui a sugestão é «segura» (frontend: SAFE_CONFIDENCE) — a ambiguidade tem de ficar abaixo. */
export const SAFE_CONFIDENCE = 0.9;

export interface CandidateScore {
  confidence: number;
  /**
   * Pontuação sem teto, para ordenar: com o teto em 1 duas faturas do mesmo fornecedor e valor
   * (NOS 49,49 todos os meses) empatavam sempre e ganhava a ordem da base de dados.
   */
  rankScore: number;
  /** Documento emitido mais de 1 dia depois do movimento (pagar antes da fatura existir é raro). */
  issuedLate: boolean;
  /** O vencimento é o próprio dia do movimento (débito direto). */
  dueOnDay: boolean;
  /** Dias até à data mais próxima do documento (999 sem datas). */
  nearestDays: number;
  /** Fornecedor aprendido para esta descrição, ou o nome do fornecedor aparece na descrição. */
  nameMatched: boolean;
  /** Valor do documento (total ou saldo em aberto) a ≤ 1 € do movimento. */
  amountMatched: boolean;
}

export function scoreCandidate(opts: {
  /** Valor usado para pontuar (total, ou saldo em aberto para faturas já parcialmente pagas). */
  candidateAmount: number;
  candidateOpenBalance: number;
  /** Datas do documento (pagamento, vencimento, emissão — YYYY-MM-DD); conta a mais próxima do movimento. */
  candidateDates: (string | null)[];
  candidateName: string;
  candidateSupplierId: string | null;
  /** Vencimento e emissão em separado (YYYY-MM-DD), para o desempate fino e a fatura emitida depois. */
  dueDate?: string | null;
  issueDate?: string | null;
  movementAmount: number;
  movementDate: Date;
  movementDesc: string;
  hintSupplierId: string | null;
}): CandidateScore {
  let score = 0;

  const amountDiff = Math.abs(opts.candidateAmount - opts.movementAmount);
  if (amountDiff === 0) {
    score += EXACT_AMOUNT_CONFIDENCE;
  } else {
    const pct = amountDiff / opts.movementAmount;
    score += Math.max(0, EXACT_AMOUNT_CONFIDENCE * (1 - pct / TOLERANCE_PCT));
  }

  // A data mais próxima: numa compra com cartão a fatura é do próprio dia mas vence 30 dias depois —
  // usar só o vencimento tirava o bónus a uma correspondência certa.
  const signed = (d: string) => Math.round((new Date(d.slice(0, 10) + "T00:00:00.000Z").getTime() - opts.movementDate.getTime()) / 86_400_000);
  const diffs = opts.candidateDates.filter((d): d is string => !!d).map((d) => Math.abs(signed(d)));
  const nearestDays = diffs.length > 0 ? Math.min(...diffs) : 999;
  if (diffs.length > 0) {
    const diff = nearestDays;
    if (diff <= 7) score += DATE_CLOSE_BONUS;
    else if (diff <= 30) score += DATE_NEAR_BONUS;
  }

  // Fornecedor aprendido (sinal mais forte — confirmado por conciliações anteriores); senão o nome na descrição.
  const hinted = !!opts.hintSupplierId && opts.candidateSupplierId === opts.hintSupplierId;
  const named = !hinted && supplierNameInDescription(opts.candidateName, opts.movementDesc);
  if (hinted) score += HINT_MATCH_BOOST;
  else if (named) score += SUPPLIER_NAME_BOOST;

  const amountMatched =
    amountDiff <= AMOUNT_MATCH_TOLERANCE_CENTS ||
    Math.abs(opts.candidateOpenBalance - opts.movementAmount) <= AMOUNT_MATCH_TOLERANCE_CENTS;

  const issuedLate = !!opts.issueDate && signed(opts.issueDate) > LATE_ISSUE_DAYS;
  const dueOnDay = !!opts.dueDate && signed(opts.dueDate) === 0;
  const confidence = issuedLate ? Math.min(NOT_SAFE_CAP, score) : Math.min(1, score);
  return { confidence, rankScore: score, issuedLate, dueOnDay, nearestDays, nameMatched: hinted || named, amountMatched };
}

type Ranked = Pick<CandidateScore, "rankScore" | "issuedLate" | "dueOnDay" | "nearestDays">;

/**
 * Ordem dos candidatos (o melhor primeiro): pontuação sem teto; depois o emitido antes do pagamento;
 * depois o que vence no próprio dia; depois a data mais próxima. Medido 2026-12-06 nas 82 conciliações
 * feitas à mão: a ordem antiga só acertava à primeira em 71 (empates a 100% entre faturas iguais).
 */
export function compareCandidates(a: Ranked, b: Ranked): number {
  if (a.rankScore !== b.rankScore) return b.rankScore - a.rankScore;
  if (a.issuedLate !== b.issuedLate) return a.issuedLate ? 1 : -1;
  if (a.dueOnDay !== b.dueOnDay) return a.dueOnDay ? -1 : 1;
  return a.nearestDays - b.nearestDays;
}

/** Diferença de pontuação a partir da qual o primeiro ganha claramente ao segundo. */
const CLEAR_LEAD = 0.1;

/**
 * Dois candidatos fortes que nada separa com clareza (mesma plausibilidade de data, mesmo «vence no
 * dia» e pontuações a menos de 0,1): escolher um seria adivinhar — nunca pode ser «segura».
 */
export function isAmbiguousPair(best: Ranked, second: Ranked): boolean {
  return (
    best.issuedLate === second.issuedLate &&
    best.dueOnDay === second.dueOnDay &&
    Math.abs(best.rankScore - second.rankScore) < CLEAR_LEAD
  );
}

/**
 * Ordena os candidatos e, quando o melhor forte é ambíguo com outro forte, baixa a confiança de
 * ambos para menos de 90%: continuam sugeridos, mas o «Confirmar» de um clique não dispara.
 */
export function rankCandidates<T extends CandidateScore>(list: readonly T[]): T[] {
  const sorted = [...list].sort(compareCandidates);
  const strong = sorted.filter(isStrongSuggestion);
  const [best, second] = strong;
  if (!best || !second || !isAmbiguousPair(best, second)) return sorted;
  const tied = new Set(strong.filter((c) => isAmbiguousPair(best, c)));
  return sorted.map((c) => (tied.has(c) && c.confidence >= SAFE_CONFIDENCE ? { ...c, confidence: NOT_SAFE_CAP } : c));
}

/** Uma sugestão só aparece com nome E valor a bater e confiança ≥ 70%. */
export function isStrongSuggestion(c: CandidateScore): boolean {
  return c.nameMatched && c.amountMatched && c.confidence >= SUGGESTION_MIN_CONFIDENCE;
}
