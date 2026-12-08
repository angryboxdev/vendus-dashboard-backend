import { describe, expect, it } from "@jest/globals";
import { CsvStatementParser, ParseError } from "../../adapters/out/csv-statement-parser.adapter.js";

// Extrato fictício (descrições e valores inventados), sem coluna «Saldo» — como o XLSX convertido.
const csv = (...rows: string[]) => Buffer.from(["Data mov.;Descrição;Montante", ...rows].join("\n"), "utf-8");
const parser = new CsvStatementParser();

describe("CsvStatementParser — datas", () => {
  it("aceita DD-MM-AAAA, DD/MM/AA e AAAA-MM-DD (XLSX convertido)", () => {
    const r = parser.parse(csv("02-07-2026;COMPRA A;-10,00", "03/07/26;COMPRA B;-5,00", "2026-07-04;COMPRA C;-1,00"));
    expect(r.movements.map((m) => m.bookingDate.toISOString().slice(0, 10))).toEqual(["2026-07-02", "2026-07-03", "2026-07-04"]);
  });

  it("uma data impossível (31-02) é erro — nunca descarta o movimento em silêncio", () => {
    expect(() => parser.parse(csv("02-07-2026;COMPRA A;-10,00", "31-02-2026;COMPRA B;-5,00"))).toThrow(ParseError);
  });

  it("linhas de rodapé sem data continuam a ser ignoradas", () => {
    const r = parser.parse(csv("02-07-2026;COMPRA A;-10,00", "Saldo final;Total;-10,00"));
    expect(r.movements).toHaveLength(1);
  });
});
