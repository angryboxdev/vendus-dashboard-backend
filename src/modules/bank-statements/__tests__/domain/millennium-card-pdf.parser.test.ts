import { describe, it, expect } from "@jest/globals";
import { parseStatementPdf } from "../../domain/services/statement-pdf/statement-pdf-registry.js";
import type { PdfDocumentText, PdfTextItem } from "../../domain/services/statement-pdf/pdf-text.js";

/**
 * Extrato FICTÍCIO com o layout do extrato de cartão de crédito do Millennium BCP (mesmas colunas e
 * posições; contas, titular, lojas e valores inventados). Cada linha: [y, [x, texto]…].
 */
type Row = [number, ...[number, string][]];
const page = (...rows: Row[]): PdfTextItem[] => rows.flatMap(([y, ...cells]) => cells.map(([x, str]) => ({ x, y, str })));

const SIDE_TEXT: Row = [144, [13, "Banco Comercial Português, S.A., Sede: Rua Fictícia, 1, 0000-000 Porto"]];
const FOOTER = (n: string): Row[] => [[85, [554, `Pág. ${n}`]], [45, [57, "www.millenniumbcp.pt"], [272, "O custo das comunicações depende do tarifário"]]];
const SUMMARY_HEADER: Row[] = [
  [348, [60, "Saldo em Dívida à Data do"], [272, "Créditos"], [389, "Débitos"], [451, "Saldo em Dívida à Data do"]],
  [337, [60, "Extrato Anterior"], [508, "Extrato Atual"]],
];

/** Página 1 de um extrato mensal: resumo da conta-cartão da empresa. */
function companyPage(number: string, period: string, debitDate: string, summary: [string, string, string, string]): PdfTextItem[] {
  return page(
    [712, [300, "#S#"], [302, "EMPRESA FICTICIA LDA"], [490, "#E#"]],
    [556, [57, "EXTRATO SILVER EMPRESAS"], [478, `N. ${number}`]],
    [489, [57, "Extrato de:"], [181, period], [295, "Conta a Debitar:"], [396, "12345678901 MILLENNIUM BCP"]],
    [475, [57, "Conta Cartão:"], [181, "1111111-222220-00-0"], [295, "Pagamento a Efetuar:"], [396, summary[3]]],
    [447, [57, "Tipo de Operação:"], [181, "Cartão de Crédito"], [295, "Data do Débito:"], [396, debitDate]],
    [433, [57, "Limite de Crédito:"], [181, "1 500.00"]],
    [418, [57, "Moeda:"], [181, "EUR"]],
    [370, [57, "RESUMO DE MOVIMENTOS"]],
    ...SUMMARY_HEADER,
    [323, [60, summary[0]], [274, summary[1]], [387, summary[2]], [529, summary[3]]],
    SIDE_TEXT,
    ...FOOTER("1/3"),
  );
}

/** «PAGAMENTO CENTRALIZADO»: «Titular» é título de coluna, não o campo. */
const centralizedPage = (): PdfTextItem[] =>
  page(
    [700, [57, "PAGAMENTO CENTRALIZADO"]],
    [680, [57, "Conta Cartão"], [160, "Titular"], [240, "Limite de Crédito"], [330, "Opção Pagamento"]],
    [668, [57, "1111111-222221-00-0"], [160, "TITULAR FICTICIO"]],
    ...FOOTER("2/3"),
  );

/** Secção do titular: resumo + cabeçalho da tabela de detalhe (formato antigo, datas completas). */
function holderHeaderOld(number: string, period: string, summary: [string, string, string, string]): Row[] {
  return [
    [700, [57, "EXTRATO SILVER EMPRESAS"], [478, `N. ${number}`]],
    [633, [57, "Extrato de:"], [181, period], [327, "Moeda:"], [429, "EUR"]],
    [619, [57, "Conta Cartão:"], [181, "1111111-222221-00-0"]],
    [562, [57, "Titular"], [181, "TITULAR FICTICIO"]],
    [528, [57, "RESUMO DE MOVIMENTOS"]],
    [506, [60, "Saldo em Dívida à Data do"], [272, "Créditos"], [389, "Débitos"], [451, "Saldo em Dívida à Data do"]],
    [495, [60, "Extrato Anterior"], [508, "Extrato Atual"]],
    [481, [60, summary[0]], [274, summary[1]], [387, summary[2]], [546, summary[3]]],
    [390, [57, "DETALHE DOS MOVIMENTOS"]],
    [370, [57, "Data"], [106, "Data"]],
    [362, [57, "Movimento"], [106, "Valor"], [160, "Descritivo"], [311, "Rede"], [457, "Débito"], [535, "Crédito"]],
  ];
}

/** Junho, formato antigo: «2026/05/30 2026/06/01», a rede «VIS» na linha de baixo. */
function juneStatement(): PdfTextItem[][] {
  return [
    companyPage("2026/007", "2026/06/01 a 2026/06/30", "2026/07/20", ["500.00", "500.00", "1 290.00", "1 290.00"]),
    centralizedPage(),
    page(
      ...holderHeaderOld("2026/007", "2026/06/01 a 2026/06/30", ["0.00", "1 290.00", "1 290.00", "0.00"]),
      [348, [57, "2026/05/30 2026/06/01"], [163, "COMPRA 4321 GROSSISTA EXEMPLO GAIA"], [464, "90.00"]],
      [334, [319, "VIS"]],
      SIDE_TEXT, // texto da margem a meio da tabela: ignorado
      [320, [57, "2026/06/13 2026/06/15"], [163, "COMPRA 4321 LOJA FICTICIA PORTO"], [455, "1 000.00"]],
      [306, [319, "VIS"]],
      [292, [57, "2026/06/22 2026/06/23"], [163, "COMPRA 4321 GROSSISTA EXEMPLO GAIA"], [459, "200.00"]],
      [278, [319, "VIS"]],
      [264, [57, "2026/06/30 2026/06/30"], [163, "TRANSF P/CONTA EMPR"], [531, "1 290.00"]],
      ...FOOTER("3/3"),
    ),
  ];
}

/** Janeiro, formato novo: «12/30 01/02» (ano anterior), descritivo partido, «VIS» na mesma linha. */
function januaryStatement(): PdfTextItem[][] {
  return [
    companyPage("2027/002", "2027/01/01 a 2027/01/31", "2027/02/22", ["80.00", "80.00", "65.50", "65.50"]),
    page(
      [697, [57, "EXTRATO SILVER EMPRESAS"], [473, "N. 2027/002"]],
      [624, [57, "Extrato de:"], [181, "2027/01/01 a 2027/01/31"], [323, "Moeda:"], [442, "EUR"]],
      [539, [57, "Titular"], [181, "TITULAR FICTICIO"]],
      [492, [57, "RESUMO DE MOVIMENTOS"]],
      [468, [57, "Saldo em Dívida à Data do"], [264, "Créditos"], [382, "Débitos"], [443, "Saldo em Dívida à Data"]],
      [449, [57, "Extrato Anterior"], [479, "do Extrato Atual"]],
      [430, [60, "0.00"], [275, "65.50"], [389, "65.50"], [543, "0.00"]],
      [278, [57, "DETALHE DOS MOVIMENTOS"]],
      [251, [57, "Data"], [91, "Data"], [128, "Descritivo"], [326, "Rede"], [456, "Débito"], [528, "Crédito"]],
      [232, [57, "Mov."], [91, "Valor"]],
      [215, [57, "12/30 01/02"], [129, "COMPRA 4321 GROSSISTA"], [337, "VIS"], [463, "40.00"]],
      [203, [129, "EXEMPLO S MAMEDE IN"]],
      [186, [57, "01/10 01/11"], [129, "COMPRA 4321 LOJA FICTICIA"], [337, "VIS"], [469, "25.50"]],
      [173, [129, "VILA NOVA"]],
      [156, [57, "01/31 01/30"], [129, "TRANSF P/CONTA EMPR"], [533, "65.50"]],
      ...FOOTER("3 / 3"),
    ),
  ];
}

describe("Extrato de cartão de crédito Millennium BCP (PDF)", () => {
  it("reconhece o modelo e lê compras como saídas e a transferência para a conta-empresa como entrada", () => {
    const s = parseStatementPdf({ pages: juneStatement() })!;
    expect(s).toMatchObject({
      template: "millennium_card_pdf",
      accountNumber: "1111111-222220-00-0",
      accountLabel: "CARTÃO SILVER EMPRESAS",
      statementNumber: "2026/007",
      openingBalance: 0,
      closingBalance: 0,
      issues: [],
      creditCard: { lastFourDigits: "4321", holderName: "TITULAR FICTICIO", creditLimitCents: 150_000, billingCycleDay: 20 },
    });
    expect(s.periodStart?.toISOString().slice(0, 10)).toBe("2026-06-01");
    expect(s.movements.map((m) => [m.bookingDate.toISOString().slice(0, 10), m.valueDate.toISOString().slice(0, 10), m.movementType, m.amount, m.balanceAfter, m.description])).toEqual([
      ["2026-05-30", "2026-06-01", "debit", 9_000, -9_000, "COMPRA 4321 GROSSISTA EXEMPLO GAIA"],
      ["2026-06-13", "2026-06-15", "debit", 100_000, -109_000, "COMPRA 4321 LOJA FICTICIA PORTO"],
      ["2026-06-22", "2026-06-23", "debit", 20_000, -129_000, "COMPRA 4321 GROSSISTA EXEMPLO GAIA"],
      ["2026-06-30", "2026-06-30", "credit", 129_000, 0, "TRANSF P/CONTA EMPR"],
    ]);
  });

  it("formato novo: datas «MM/DD» no ano certo (compra de 30/12 num extrato de janeiro) e descritivo partido", () => {
    const s = parseStatementPdf({ pages: januaryStatement() })!;
    expect(s.issues).toEqual([]);
    expect(s.movements.map((m) => [m.bookingDate.toISOString().slice(0, 10), m.valueDate.toISOString().slice(0, 10), m.movementType, m.amount, m.description])).toEqual([
      ["2026-12-30", "2027-01-02", "debit", 4_000, "COMPRA 4321 GROSSISTA EXEMPLO S MAMEDE IN"],
      ["2027-01-10", "2027-01-11", "debit", 2_550, "COMPRA 4321 LOJA FICTICIA VILA NOVA"],
      ["2027-01-31", "2027-01-30", "credit", 6_550, "TRANSF P/CONTA EMPR"],
    ]);
  });

  it("vários meses no mesmo ficheiro: um só extrato com o período todo; uma cópia repetida de um mês é ignorada", () => {
    const s = parseStatementPdf({ pages: [...januaryStatement(), ...juneStatement(), ...juneStatement()] })!;
    expect(s.issues).toEqual([]);
    expect(s.statementNumber).toBe("2026/007 a 2027/002");
    expect(s.periodStart?.toISOString().slice(0, 10)).toBe("2026-06-01");
    expect(s.periodEnd?.toISOString().slice(0, 10)).toBe("2027-01-31");
    expect(s.movements).toHaveLength(7);
    expect(s.movements[0]!.description).toBe("COMPRA 4321 GROSSISTA EXEMPLO GAIA"); // ordenado pelo período
  });

  it("um valor mal lido não bate com o resumo do banco → importação bloqueada", () => {
    const pages = juneStatement();
    const detail = pages[2]!;
    const item = detail.find((i) => i.str === "200.00")!;
    item.str = "20.00";
    const s = parseStatementPdf({ pages })!;
    expect(s.issues).toEqual([expect.objectContaining({ code: "closing_mismatch", blocking: true })]);
  });

  it("um movimento com data mas sem valor bloqueia", () => {
    const pages = juneStatement();
    pages[2] = pages[2]!.filter((i) => i.str !== "200.00");
    const s = parseStatementPdf({ pages })!;
    expect(s.issues.some((i) => i.code === "movement_without_amount" && i.blocking)).toBe(true);
  });

  it("um PDF do «Extrato Combinado» não é confundido com o do cartão", () => {
    const combined: PdfDocumentText = {
      pages: [page([628, [99, "EXTRATO COMBINADO"]], [600, [57, "DESCRITIVO"]], [58, [57, "www.millenniumbcp.pt"]])],
    };
    expect(parseStatementPdf(combined)?.template).toBe("millennium_pdf");
  });
});
