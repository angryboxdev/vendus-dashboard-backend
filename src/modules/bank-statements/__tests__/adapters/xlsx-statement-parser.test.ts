import { describe, expect, it } from "@jest/globals";
import * as XLSX from "xlsx";
import { XlsxStatementParser } from "../../adapters/out/xlsx-statement-parser.adapter.js";

// Extrato fictício com datas como células de data do Excel (formato americano por omissão).
function workbook(rows: (string | number | Date)[][]): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Movimentos");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("XlsxStatementParser — datas", () => {
  it("lê as células de data pelo dia certo (nunca mês/dia americano) e não perde os dias 13–31", () => {
    const r = new XlsxStatementParser().parse(workbook([
      ["Data Lançamento", "Descrição", "Montante"],
      [new Date(Date.UTC(2026, 5, 1)), "COMPRA A", 59.3],
      [new Date(Date.UTC(2026, 5, 20)), "COMPRA B", 10],
      [new Date(Date.UTC(2026, 6, 31)), "COMPRA C", 5],
    ]));
    expect(r.movements.map((m) => m.bookingDate.toISOString().slice(0, 10))).toEqual(["2026-06-01", "2026-06-20", "2026-07-31"]);
  });

  it("datas escritas como texto DD-MM-AAAA continuam a funcionar", () => {
    const r = new XlsxStatementParser().parse(workbook([
      ["Data Lançamento", "Descrição", "Montante"],
      ["02-07-2026", "COMPRA A", -10],
    ]));
    expect(r.movements[0]!.bookingDate.toISOString().slice(0, 10)).toBe("2026-07-02");
  });
});
