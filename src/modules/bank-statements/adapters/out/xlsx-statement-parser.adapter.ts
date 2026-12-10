import * as XLSX from "xlsx";
import { CsvStatementParser, ParseError } from "./csv-statement-parser.adapter.js";
import type { ParsedStatement } from "./csv-statement-parser.adapter.js";

/**
 * `SSF` não é exportado pelo nome quando o servidor corre em ESM (o `xlsx` 0.18 é CommonJS e o Node só
 * deteta `read`, `utils`, `write`…): `XLSX.SSF` ficava `undefined` e todos os extratos XLSX falhavam em
 * produção desde 2026-12-07 (nos testes, em CommonJS, funcionava). Vem do `default` quando existe.
 */
const SSF: typeof XLSX.SSF = (XLSX as unknown as { default?: typeof XLSX }).default?.SSF ?? XLSX.SSF;

/**
 * Parses a Portuguese bank XLSX file.
 *
 * Strategy: read the first sheet via SheetJS, convert it to CSV (semicolon-separated),
 * then delegate to CsvStatementParser — reusing all header detection, amount parsing,
 * date parsing and balance inference logic.
 */
/**
 * O `sheet_to_csv` escreve as datas no formato da célula — o 14 do Excel é o americano «m/d/yy»
 * («6/20/26» = 20 de junho), que o parser lê como DD/MM: 1/6 virava 6/1 e os dias 13–31 eram datas
 * impossíveis (medido 2026-12-07 no extrato do cartão de crédito: só 12 das compras entraram, com as
 * datas trocadas). Aqui cada célula de data passa a «DD/MM/AAAA», calculada a partir do número de série
 * (`SSF.parse_date_code`, sem fusos horários).
 */
function writeDatesAsDayMonthYear(sheet: XLSX.WorkSheet): void {
  for (const [ref, cell] of Object.entries(sheet)) {
    if (ref.startsWith("!") || !cell || typeof cell !== "object") continue;
    const c = cell as XLSX.CellObject;
    if (c.t !== "n" || typeof c.v !== "number") continue;
    const format = typeof c.z === "string" ? c.z : null;
    if (!format || !SSF.is_date(format)) continue;
    const d = SSF.parse_date_code(c.v);
    if (!d || !d.y) continue;
    c.w = `${String(d.d).padStart(2, "0")}/${String(d.m).padStart(2, "0")}/${d.y}`;
  }
}

export class XlsxStatementParser {
  private readonly csvParser = new CsvStatementParser();

  parse(buffer: Buffer): ParsedStatement {
    let workbook: XLSX.WorkBook;
    try {
      // Sem cellDates: as datas ficam como número de série do Excel e são escritas abaixo em DD/MM/AAAA.
      workbook = XLSX.read(buffer, { type: "buffer", cellNF: true });
    } catch {
      throw new ParseError("Invalid or corrupted XLSX file");
    }

    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new ParseError("XLSX file contains no sheets");

    const sheet = workbook.Sheets[sheetName]!;
    writeDatesAsDayMonthYear(sheet);

    // Convert to semicolon-separated CSV so the existing parser handles all the logic.
    // raw: false → formatted cell values (so numbers keep their Portuguese locale formatting).
    // We use FS ";" because Portuguese CSVs use semicolons and the parser already handles both.
    const csv = XLSX.utils.sheet_to_csv(sheet, { FS: ";", rawNumbers: false });

    return this.csvParser.parse(Buffer.from(csv, "utf-8"));
  }
}
