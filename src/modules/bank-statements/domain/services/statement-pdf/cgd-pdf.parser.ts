import type { ParsedMovement } from "../../ports/in/bank-statement.ports.js";
import type { ParsedBankStatement, StatementReadIssue } from "./parsed-statement.js";
import { documentLines, type PdfDocumentText, type PdfLine } from "./pdf-text.js";

/**
 * Extrato «Consultar extrato» da Caixa Geral de Depósitos (Caixadirecta Empresas) em PDF.
 *
 * Lê-se por posição (nunca por IA): as colunas Data mov. | Data valor | Origem | Descrição |
 * Movimento | Estorno | Saldo contabilístico após movimento vêm do cabeçalho da tabela, repetido em
 * cada página. O valor do movimento já traz o sinal («-1.404,66» = saída). Os movimentos vêm do mais
 * recente para o mais antigo e o descritivo parte-se em várias linhas («TRANSF» / «ENTRE» / «CONTAS»).
 * O cabeçalho dá a conta, o intervalo e os saldos inicial e final; cada movimento traz o saldo após
 * ele — a cadeia de saldos valida a leitura (se não fechar, a importação é bloqueada).
 */

const DATE = /^(\d{2})-(\d{2})-(\d{4})$/;
const AMOUNT = /^-?\d{1,3}(?:\.\d{3})*,\d{2}$/;
const STOP = /^(Caso necessite|Caixadirecta Empresas|Conta \d+$|\d+ de \d+$|Caixa Geral de Depósitos, S\.A\.)/;

export function isCgdStatement(doc: PdfDocumentText): boolean {
  const text = documentLines(doc).flat().map((l) => l.text).join("\n");
  return /Caixa Geral de Depósitos|Caixadirecta/i.test(text) && /Consultar extrato/i.test(text) && /Data mov\./.test(text) && /Saldo contabilístico/i.test(text);
}

const utcDate = (d: string): Date | null => {
  const m = DATE.exec(d);
  return m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))) : null;
};
/** «-1.404,66» → -140466 cêntimos. */
const cents = (raw: string): number => Math.round(Number(raw.replace(/\./g, "").replace(",", ".")) * 100);

/** Valor a seguir ao rótulo, na mesma linha («Conta  0283008444830 - EUR - Conta à ordem»). */
function field(lines: PdfLine[], label: string): string | null {
  for (const l of lines) {
    const i = l.items.findIndex((it) => it.str.trim() === label);
    if (i >= 0) return l.items.slice(i + 1).map((it) => it.str.trim()).join(" ").trim() || null;
  }
  return null;
}

interface Columns {
  descMinX: number;
  /** Valores a partir daqui; antes de `estornoMinX` = Movimento; a partir de `balanceMinX` = Saldo. */
  amountMinX: number;
  estornoMinX: number;
  balanceMinX: number;
}

function tableColumns(line: PdfLine): Columns | null {
  const x = (label: string) => line.items.find((i) => i.str.trim() === label)?.x;
  const desc = x("Descrição");
  const movement = x("Movimento");
  const estorno = x("Estorno");
  const balance = x("Saldo");
  if (desc === undefined || movement === undefined || estorno === undefined || balance === undefined) return null;
  // Valores alinhados à direita: «-10.000,00» começa ~4 pt antes do título «Movimento»; os saldos
  // grandes começam antes do título «Saldo» (que fica à direita) — a fronteira fica entre colunas.
  return { descMinX: desc - 8, amountMinX: movement - 30, estornoMinX: estorno - 5, balanceMinX: (estorno + balance) / 2 + 5 };
}

export function parseCgdStatement(doc: PdfDocumentText): ParsedBankStatement {
  const pages = documentLines(doc);
  const all = pages.flat();
  const issues: StatementReadIssue[] = [];

  const account = /^(\d{6,})\s*-\s*([A-Z]{3})\s*-\s*(.+)$/.exec(field(all, "Conta") ?? "");
  const period = /^(\d{2}-\d{2}-\d{4})\s+a\s+(\d{2}-\d{2}-\d{4})$/.exec(field(all, "Intervalo de") ?? "");
  const openingRaw = field(all, "Saldo contabilístico Inicial");
  const closingRaw = field(all, "Saldo contabilístico final");
  const opening = openingRaw && AMOUNT.test(openingRaw) ? cents(openingRaw) : null;
  const closing = closingRaw && AMOUNT.test(closingRaw) ? cents(closingRaw) : null;

  // Pela ordem do documento (mais recente primeiro); inverte-se no fim, mantendo a ordem dentro do dia.
  const newestFirst: ParsedMovement[] = [];
  for (const lines of pages) {
    let columns: Columns | null = null;
    for (const line of lines) {
      const header = tableColumns(line);
      if (header) {
        columns = header;
        continue;
      }
      if (!columns) continue;
      if (STOP.test(line.text)) break;
      const cols = columns;

      const dates = line.items.filter((i) => i.x < cols.descMinX && DATE.test(i.str.trim()));
      const description = line.items.filter((i) => i.x >= cols.descMinX && i.x < cols.amountMinX).map((i) => i.str.trim()).join(" ").replace(/\s+/g, " ").trim();
      const amounts = line.items.filter((i) => i.x >= cols.amountMinX && AMOUNT.test(i.str.trim()));
      const movement = amounts.filter((i) => i.x < cols.estornoMinX);
      const reversal = amounts.filter((i) => i.x >= cols.estornoMinX && i.x < cols.balanceMinX);
      const balance = amounts.filter((i) => i.x >= cols.balanceMinX);

      if (dates.length === 0) {
        // «saldo contabilístico após movimento» (cabeçalho partido) ou continuação do descritivo.
        const last = newestFirst[newestFirst.length - 1];
        if (last && description && amounts.length === 0) last.description = `${last.description} ${description}`;
        continue;
      }
      const bookingDate = utcDate(dates[0]!.str.trim());
      const valueDate = utcDate((dates[1] ?? dates[0]!).str.trim());
      const signed = movement.length === 1 ? cents(movement[0]!.str.trim()) : reversal.length === 1 ? cents(reversal[0]!.str.trim()) : null;
      if (!bookingDate || !valueDate || signed === null || signed === 0 || balance.length !== 1) {
        issues.push({ code: "movement_without_amount", message: `Movimento sem valor, data ou saldo legível: «${description || line.text}».`, blocking: true });
        continue;
      }
      if (reversal.length > 0 && movement.length === 0) {
        issues.push({ code: "movement_without_amount", message: `Movimento de estorno em ${dates[0]!.str.trim()} («${description}»): confirme o sentido depois de importar.`, blocking: false });
      }
      newestFirst.push({
        bookingDate,
        valueDate,
        description: description || "(sem descritivo)",
        amount: Math.abs(signed),
        balanceAfter: cents(balance[0]!.str.trim()),
        movementType: signed < 0 ? "debit" : "credit",
      });
    }
  }
  const movements = newestFirst.reverse();

  if (!account) issues.push({ code: "missing_account", message: "Não foi possível ler o número da conta.", blocking: true });
  if (!period) issues.push({ code: "missing_period", message: "Não foi possível ler o intervalo do extrato.", blocking: true });
  if (opening === null) issues.push({ code: "missing_opening", message: "Não foi encontrado o saldo contabilístico inicial.", blocking: true });
  if (closing === null) issues.push({ code: "missing_closing", message: "Não foi encontrado o saldo contabilístico final.", blocking: true });
  if (opening !== null) {
    let running = opening;
    let breaks = 0;
    for (const m of movements) {
      running += m.movementType === "credit" ? m.amount : -m.amount;
      if (running !== m.balanceAfter) {
        if (++breaks <= 3) {
          issues.push({
            code: "balance_chain_break",
            message: `O saldo não bate em ${m.bookingDate.toISOString().slice(0, 10)} «${m.description}»: esperado ${(running / 100).toFixed(2)}, extrato ${(m.balanceAfter / 100).toFixed(2)}.`,
            blocking: true,
          });
        }
        running = m.balanceAfter;
      }
    }
    if (closing !== null && running !== closing) {
      issues.push({ code: "closing_mismatch", message: `Os movimentos terminam em ${(running / 100).toFixed(2)} mas o saldo final é ${(closing / 100).toFixed(2)}.`, blocking: true });
    }
  }

  return {
    template: "cgd_pdf",
    bankName: "Caixa Geral de Depósitos",
    accountNumber: account?.[1] ?? null,
    iban: null,
    bic: null,
    nib: null,
    currency: account?.[2] ?? "EUR",
    accountLabel: account?.[3]?.trim() ?? null,
    statementNumber: null,
    periodStart: period ? utcDate(period[1]!) : null,
    periodEnd: period ? utcDate(period[2]!) : null,
    openingBalance: opening,
    closingBalance: closing,
    movements,
    issues,
  };
}
