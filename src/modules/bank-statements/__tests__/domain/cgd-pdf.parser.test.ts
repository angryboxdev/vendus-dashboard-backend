import { describe, it, expect } from "@jest/globals";
import { parseStatementPdf } from "../../domain/services/statement-pdf/statement-pdf-registry.js";
import type { PdfDocumentText, PdfTextItem } from "../../domain/services/statement-pdf/pdf-text.js";

/**
 * «Consultar extrato» FICTÍCIO com o layout da Caixa Geral de Depósitos (mesmas colunas e posições;
 * empresa, conta, descritivos e valores inventados). Cada linha: [y, [x, texto]…].
 */
type Row = [number, ...[number, string][]];
const page = (...rows: Row[]): PdfTextItem[] => rows.flatMap(([y, ...cells]) => cells.map(([x, str]) => ({ x, y, str })));

const TABLE_HEADER = (y: number): Row[] => [
  [y, [87, "Data mov."], [152, "Data valor"], [217, "Origem"], [282, "Descrição"], [366, "Movimento"], [443, "Estorno"], [516, "Saldo"]],
  [y - 10, [486, "contabilístico"]],
  [y - 20, [519, "após"]],
  [y - 30, [495, "movimento"]],
];
const FOOTER = (n: string): Row[] => [
  [31, [261, "Conta 0123456789012"]],
  [26, [549, `${n} de 2`]],
  [15, [85, "Caixa Geral de Depósitos, S.A. - Sede Social: Rua Fictícia, 1 - Capital Social fictício"]],
];

function statement(closing = "1.225,50"): PdfDocumentText {
  return {
    pages: [
      page(
        [713, [463, "Consultar extrato"]],
        [652, [85, "Empresa EMPRESA FICTICIA,LDA"]],
        [616, [179, "Conta"], [222, "0123456789012 - EUR - Conta à ordem"]],
        [601, [156, "Intervalo de"], [222, "01-06-2026 a 30-09-2026"]],
        [571, [100, "Saldo contabilístico Inicial"], [222, "100,00"]],
        [556, [106, "Saldo contabilístico final"], [222, closing]],
        ...TABLE_HEADER(532),
        // Do mais recente para o mais antigo; descritivo partido em várias linhas.
        [488, [87, "20-09-2026"], [152, "20-09-2026"], [217, "LCRT"], [282, "SEGURADORA"], [390, "-5,98"], [507, "1.225,50"]],
        [478, [282, "EXEMPLO"]],
        [464, [87, "10-09-2026"], [152, "10-09-2026"], [217, "0003"], [282, "TRANSF"], [370, "-10.000,00"], [502, "1.231,48"]],
        [454, [282, "ENTRE"]],
        [444, [282, "CONTAS"]],
        [430, [87, "01-09-2026"], [152, "31-08-2026"], [217, "LCRT"], [282, "FATURA 2026"], [381, "-268,52"], [502, "11.231,48"]],
        [420, [282, "7"]],
        ...FOOTER("1"),
      ),
      page(
        ...TABLE_HEADER(745),
        [701, [87, "12-06-2026"], [152, "12-06-2026"], [217, "0002"], [282, "TRF"], [372, "11.400,00"], [502, "11.500,00"]],
        [691, [282, "Caixadirecta"]],
        [681, [282, "123456789"]],
        [310, [85, "Caso necessite de obter alguma informação adicional, contacte o Serviço Caixadirecta Empresas"]],
        [264, [85, "Caixadirecta Empresas"]],
        ...FOOTER("2"),
      ),
    ],
  };
}

describe("«Consultar extrato» da Caixa Geral de Depósitos (PDF)", () => {
  it("reconhece o modelo, lê a conta, o intervalo e os saldos, e põe os movimentos por ordem cronológica", () => {
    const s = parseStatementPdf(statement())!;
    expect(s).toMatchObject({
      template: "cgd_pdf",
      bankName: "Caixa Geral de Depósitos",
      accountNumber: "0123456789012",
      accountLabel: "Conta à ordem",
      currency: "EUR",
      openingBalance: 10_000,
      closingBalance: 122_550,
      issues: [],
    });
    expect(s.periodStart?.toISOString().slice(0, 10)).toBe("2026-06-01");
    expect(s.periodEnd?.toISOString().slice(0, 10)).toBe("2026-09-30");
    expect(s.movements.map((m) => [m.bookingDate.toISOString().slice(0, 10), m.valueDate.toISOString().slice(0, 10), m.movementType, m.amount, m.balanceAfter, m.description])).toEqual([
      ["2026-06-12", "2026-06-12", "credit", 1_140_000, 1_150_000, "TRF Caixadirecta 123456789"],
      ["2026-09-01", "2026-08-31", "debit", 26_852, 1_123_148, "FATURA 2026 7"],
      ["2026-09-10", "2026-09-10", "debit", 1_000_000, 123_148, "TRANSF ENTRE CONTAS"],
      ["2026-09-20", "2026-09-20", "debit", 598, 122_550, "SEGURADORA EXEMPLO"],
    ]);
  });

  it("o saldo final não bate com os movimentos → importação bloqueada", () => {
    const s = parseStatementPdf(statement("1.300,00"))!;
    expect(s.issues).toEqual([expect.objectContaining({ code: "closing_mismatch", blocking: true })]);
  });

  it("um valor mal lido parte a cadeia de saldos → bloqueia", () => {
    const doc = statement();
    doc.pages[0]!.find((i) => i.str === "-268,52")!.str = "-268,25";
    const s = parseStatementPdf(doc)!;
    expect(s.issues.some((i) => i.code === "balance_chain_break" && i.blocking)).toBe(true);
  });
});
