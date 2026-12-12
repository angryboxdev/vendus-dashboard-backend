import type { InvoiceMatchReadPort } from "../../domain/ports/out/invoice-match-read.port.js";
import type { PayableEntryMatchReadPort } from "../../domain/ports/out/payable-entry-match-read.port.js";
import type { OccurrenceMatchReadPort } from "../../domain/ports/out/occurrence-match-read.port.js";
import type { InvoiceBankMatchReadPort } from "../../../invoices/domain/ports/in/bank-match-read.port.js";
import type { PayableBankMatchReadPort } from "../../../payable-entries/domain/ports/in/bank-match-read.port.js";
import type { OccurrenceBankMatchReadPort } from "../../../payable-recurrences/domain/ports/in/bank-match-read.port.js";

/**
 * F6b-4: faturas, contas a pagar e ocorrências lidas pelas portas de entrada dos donos (ligadas em
 * `server.ts`), nunca pelas tabelas. O contrato é o mesmo (o SQL foi movido para cada módulo sem
 * alterações), por isso a porta do dono serve diretamente as portas de saída deste módulo.
 */
export const invoicesMatchReadAdapter = (port: InvoiceBankMatchReadPort): InvoiceMatchReadPort => port;
export const payableEntriesMatchReadAdapter = (port: PayableBankMatchReadPort): PayableEntryMatchReadPort => port;
export const payableRecurrencesMatchReadAdapter = (port: OccurrenceBankMatchReadPort): OccurrenceMatchReadPort => port;
