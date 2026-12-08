import type { ParsedMovement } from "../../ports/in/bank-statement.ports.js";
import type { ParsedBankStatement, StatementReadIssue } from "./parsed-statement.js";
import { documentLines, type PdfDocumentText, type PdfLine } from "./pdf-text.js";

/**
 * Extrato de cartão de crédito do Millennium BCP em PDF («EXTRATO SILVER EMPRESAS N. 2026/007», e os
 * outros cartões com o mesmo layout). Um ficheiro pode juntar vários meses: cada extrato mensal tem
 * o resumo da conta-cartão da empresa e, depois, a secção do titular com o «DETALHE DOS MOVIMENTOS».
 *
 * Lê-se por posição (nunca por IA). As colunas «Débito» e «Crédito» vêm do cabeçalho da tabela:
 * - Débito = compra com o cartão → SAÍDA da conta-cartão;
 * - Crédito = «TRANSF P/CONTA EMPR» (a dívida do mês passa para o pagamento centralizado, que o banco
 *   debita na conta à ordem no dia 20 seguinte) → ENTRADA, contrapartida desse pagamento.
 * Os movimentos saem já no sentido da conta (saldo = −dívida), por isso a importação não os inverte.
 *
 * Validação: em cada extrato mensal, a soma das compras e dos créditos tem de bater com uma linha do
 * «RESUMO DE MOVIMENTOS» (a do titular); o saldo em dívida anterior/atual dessa linha dá os saldos.
 * Formatos de data: «2026/05/30» (extratos antigos) e «09/01» (novos, ano pelo período).
 */

const FULL_DATE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
const SHORT_DATE = /^(\d{2})\/(\d{2})$/;
const AMOUNT = /^-?\d{1,3}(?: \d{3})*\.\d{2}$/;
/** O texto lateral do banco («Banco Comercial Português…», «Capital Social…») fica na margem esquerda. */
const MARGIN_MAX_X = 40;
/** Fim da área útil da página (rodapé). */
const FOOTER = /^Pág\.?\s*\d/;

export function isMillenniumCardStatement(doc: PdfDocumentText): boolean {
  const text = documentLines(doc).flat().map((l) => l.text).join("\n");
  return /millenniumbcp|Banco Comercial Portugu/i.test(text) && /Tipo de Operação:\s*Cartão de Crédito/i.test(text) && /DETALHE DOS MOVIMENTOS/.test(text);
}

const utcDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

function cents(raw: string): number {
  return Math.round(Number(raw.replace(/\s/g, "")) * 100);
}

/** «09/01» → data no ano do período (um extrato de janeiro com compras de 30/12 fica no ano anterior). */
function resolveShortDate(month: number, day: number, periodStart: Date | null, periodEnd: Date | null): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || (!periodStart && !periodEnd)) return null;
  const years = [...new Set([periodStart?.getUTCFullYear(), periodEnd?.getUTCFullYear()].filter((y): y is number => y !== undefined))];
  const from = (periodStart ?? periodEnd)!.getTime() - 62 * 86_400_000;
  const to = (periodEnd ?? periodStart)!.getTime() + 31 * 86_400_000;
  for (const y of [...years, years[0]! - 1]) {
    const date = utcDate(y, month, day);
    if (date.getTime() >= from && date.getTime() <= to) return date;
  }
  return utcDate(years[0]!, month, day);
}

interface SummaryRow {
  previous: number;
  credits: number;
  debits: number;
  current: number;
}

interface CardStatement {
  number: string;
  title: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  /** Conta-cartão da empresa (a primeira «Conta Cartão:» do extrato). */
  cardAccount: string | null;
  holder: string | null;
  creditLimit: number | null;
  debitDate: Date | null;
  currency: string | null;
  summaries: SummaryRow[];
  movements: ParsedMovement[];
  /** Já se leu a tabela de detalhe: o mesmo número outra vez é uma cópia repetida, não a secção do titular. */
  detailRead: boolean;
}

interface TableColumns {
  descMinX: number;
  /** Rede («VIS») e valores ficam daqui para a direita. */
  networkMinX: number;
  /** Fronteira entre a coluna Débito e a coluna Crédito (valores alinhados à direita). */
  creditMinX: number;
}

/** Valor do campo «Rótulo:» — o bloco seguinte na mesma linha. */
function fieldValue(line: PdfLine, label: string): string | null {
  const i = line.items.findIndex((it) => it.str.trim() === label);
  return i >= 0 ? (line.items[i + 1]?.str.trim() ?? null) : null;
}

function tableColumns(line: PdfLine): TableColumns | null {
  const x = (label: string) => line.items.find((i) => i.str.trim() === label)?.x;
  const desc = x("Descritivo");
  const network = x("Rede");
  const debit = x("Débito");
  const credit = x("Crédito");
  if (desc === undefined || debit === undefined || credit === undefined) return null;
  return { descMinX: desc - 8, networkMinX: (network ?? debit - 100) - 8, creditMinX: (debit + credit) / 2 + 10 };
}

export function parseMillenniumCardStatement(doc: PdfDocumentText): ParsedBankStatement {
  const issues: StatementReadIssue[] = [];
  const statements: CardStatement[] = [];
  const seen = new Set<string>();
  let current = null as CardStatement | null;
  let skipping = false; // extrato repetido no mesmo ficheiro: ignora-se a segunda cópia
  let awaitingSummary = false;

  for (const pageLines of documentLines(doc)) {
    let columns: TableColumns | null = null;
    for (const raw of pageLines) {
      const items = raw.items.filter((i) => i.x >= MARGIN_MAX_X);
      if (items.length === 0) continue;
      const line: PdfLine = { y: raw.y, items, text: items.map((i) => i.str.trim()).join(" ") };
      if (FOOTER.test(line.text)) break;

      const header = /^(EXTRATO .+?)\s+N\.\s*(\d{4}\/\d{3})$/.exec(line.text);
      if (header) {
        const number = header[2]!;
        columns = null;
        awaitingSummary = false;
        if (current?.number === number && !current.detailRead) continue; // secção do titular do mesmo extrato
        skipping = seen.has(number);
        if (skipping) continue;
        seen.add(number);
        current = { number, title: header[1]!.trim(), periodStart: null, periodEnd: null, cardAccount: null, holder: null, creditLimit: null, debitDate: null, currency: null, summaries: [], movements: [], detailRead: false };
        statements.push(current);
        continue;
      }
      if (!current || skipping) continue;

      const period = /(\d{4})\/(\d{2})\/(\d{2}) a (\d{4})\/(\d{2})\/(\d{2})/.exec(fieldValue(line, "Extrato de:") ?? "");
      if (period && !current.periodStart) {
        current.periodStart = utcDate(Number(period[1]), Number(period[2]), Number(period[3]));
        current.periodEnd = utcDate(Number(period[4]), Number(period[5]), Number(period[6]));
      }
      const account = fieldValue(line, "Conta Cartão:");
      if (account && !current.cardAccount) current.cardAccount = account;
      // «Titular» como rótulo no início da linha (no «PAGAMENTO CENTRALIZADO» é título de coluna).
      const holder = line.items[0]?.str.trim() === "Titular" ? fieldValue(line, "Titular") : null;
      if (holder && !current.holder) current.holder = holder;
      const limit = fieldValue(line, "Limite de Crédito:");
      if (limit && AMOUNT.test(limit) && current.creditLimit === null) current.creditLimit = cents(limit);
      const debitDate = FULL_DATE.exec(fieldValue(line, "Data do Débito:") ?? "");
      if (debitDate && !current.debitDate) current.debitDate = utcDate(Number(debitDate[1]), Number(debitDate[2]), Number(debitDate[3]));
      const currency = fieldValue(line, "Moeda:");
      if (currency && /^[A-Z]{3}$/.test(currency) && !current.currency) current.currency = currency;

      // RESUMO DE MOVIMENTOS: a linha dos 4 valores que se segue ao cabeçalho «Créditos … Débitos».
      if (line.items.some((i) => i.str.trim() === "Créditos") && line.items.some((i) => i.str.trim() === "Débitos") && !line.items.some((i) => i.str.trim() === "Crédito")) {
        awaitingSummary = true;
        continue;
      }
      if (awaitingSummary && line.items.length === 4 && line.items.every((i) => AMOUNT.test(i.str.trim()))) {
        const [previous, credits, debits, currentDebt] = line.items.map((i) => cents(i.str.trim())) as [number, number, number, number];
        current.summaries.push({ previous, credits, debits, current: currentDebt });
        awaitingSummary = false;
        continue;
      }
      if (/^DETALHE DOS MOVIMENTOS/.test(line.text)) {
        awaitingSummary = false;
        continue;
      }

      const tableHeader = tableColumns(line);
      if (tableHeader) {
        columns = tableHeader;
        current.detailRead = true;
        continue;
      }
      if (!columns) continue;
      const cols = columns;

      const dateTokens = line.items.filter((i) => i.x < cols.descMinX).flatMap((i) => i.str.trim().split(/\s+/));
      const dates = dateTokens.filter((t) => FULL_DATE.test(t) || SHORT_DATE.test(t));
      const description = line.items.filter((i) => i.x >= cols.descMinX && i.x < cols.networkMinX).map((i) => i.str.trim()).join(" ").replace(/\s+/g, " ").trim();
      const amounts = line.items.filter((i) => i.x >= cols.networkMinX && AMOUNT.test(i.str.trim()));

      if (dates.length === 0) {
        // «Mov. Valor» (cabeçalho partido), «VIS» (rede, na linha de baixo) ou continuação do descritivo.
        if (/^(Data|Mov\.|Movimento)\b/.test(line.text)) continue;
        const last = current.movements[current.movements.length - 1];
        if (last && description && amounts.length === 0) last.description = `${last.description} ${description}`;
        continue;
      }

      const toDate = (token: string): Date | null => {
        const full = FULL_DATE.exec(token);
        if (full) return utcDate(Number(full[1]), Number(full[2]), Number(full[3]));
        const short = SHORT_DATE.exec(token)!;
        return resolveShortDate(Number(short[1]), Number(short[2]), current!.periodStart, current!.periodEnd);
      };
      const bookingDate = toDate(dates[0]!);
      const valueDate = toDate(dates[1] ?? dates[0]!);
      if (amounts.length !== 1 || !bookingDate || !valueDate) {
        issues.push({ code: "movement_without_amount", message: `Movimento sem valor ou data legível: «${description || line.text}».`, blocking: true });
        continue;
      }
      const amount = amounts[0]!;
      current.movements.push({
        bookingDate,
        valueDate,
        description: description || "(sem descritivo)",
        amount: cents(amount.str.trim()),
        balanceAfter: 0, // calculado abaixo, pela cadeia dos extratos
        movementType: amount.x >= cols.creditMinX ? "credit" : "debit",
      });
    }
  }

  statements.sort((a, b) => (a.periodStart?.getTime() ?? 0) - (b.periodStart?.getTime() ?? 0));

  // Saldos no sentido da conta: −dívida. Cada extrato fecha pela linha do resumo que bate com os movimentos.
  const movements: ParsedMovement[] = [];
  let opening: number | null = null;
  let closing: number | null = null;
  let running: number | null = null;
  for (const s of statements) {
    if (!s.periodStart) issues.push({ code: "missing_period", message: `Não foi possível ler o período do extrato N. ${s.number}.`, blocking: true });
    const debits = s.movements.filter((m) => m.movementType === "debit").reduce((t, m) => t + m.amount, 0);
    const credits = s.movements.filter((m) => m.movementType === "credit").reduce((t, m) => t + m.amount, 0);
    const row = [...s.summaries].reverse().find((r) => r.debits === debits && r.credits === credits);
    if (!row) {
      issues.push({
        code: "closing_mismatch",
        message: `Extrato N. ${s.number}: as compras (${(debits / 100).toFixed(2)}) e os créditos (${(credits / 100).toFixed(2)}) lidos não batem com o resumo do extrato.`,
        blocking: true,
      });
      continue;
    }
    if (row.previous + row.debits - row.credits !== row.current) {
      issues.push({ code: "closing_mismatch", message: `Extrato N. ${s.number}: o resumo não fecha (anterior + débitos − créditos ≠ atual).`, blocking: true });
    }
    if (running !== null && running !== -row.previous) {
      issues.push({ code: "carry_mismatch", message: `Extrato N. ${s.number}: a dívida anterior (${(row.previous / 100).toFixed(2)}) não é a dívida final do extrato antes dele.`, blocking: false });
    }
    running = 0 - row.previous; // «0 - x» e não «-x»: sem dívida anterior o saldo é 0, não -0
    if (opening === null) opening = running;
    for (const m of s.movements) {
      running += m.movementType === "credit" ? m.amount : -m.amount;
      movements.push({ ...m, balanceAfter: running });
    }
    closing = running;
  }

  const first = statements[0];
  const last = statements[statements.length - 1];
  if (!first) issues.push({ code: "missing_period", message: "Não foi encontrado nenhum extrato mensal no PDF.", blocking: true });
  const cardAccount = last?.cardAccount ?? null;
  if (first && !cardAccount) issues.push({ code: "missing_account", message: "Não foi possível ler a conta-cartão.", blocking: true });

  return {
    template: "millennium_card_pdf",
    bankName: "Millennium BCP",
    accountNumber: cardAccount,
    iban: null,
    bic: null,
    nib: null,
    currency: last?.currency ?? "EUR",
    accountLabel: last ? last.title.replace(/^EXTRATO\b/, "CARTÃO") : null,
    statementNumber: first ? (first === last ? first.number : `${first.number} a ${last!.number}`) : null,
    periodStart: first?.periodStart ?? null,
    periodEnd: last?.periodEnd ?? null,
    openingBalance: opening,
    closingBalance: closing,
    movements,
    issues,
    creditCard: {
      lastFourDigits: cardLastFour(movements),
      holderName: last?.holder ?? null,
      creditLimitCents: last?.creditLimit ?? null,
      billingCycleDay: last?.debitDate?.getUTCDate() ?? null,
    },
  };
}

/** Os 4 últimos dígitos do cartão vêm em cada compra («COMPRA 0403 MAKRO…»): o mais frequente. */
function cardLastFour(movements: ParsedMovement[]): string | null {
  const counts = new Map<string, number>();
  for (const m of movements) {
    const d = /^COMPRA (\d{4})\b/.exec(m.description)?.[1];
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
