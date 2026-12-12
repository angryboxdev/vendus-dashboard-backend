import type { InvoicePayablesPort } from "../../../payable-entries/domain/ports/in/invoice-payables.port.js";
import type { PayableEntryWritePort } from "../../domain/ports/out/payable-entry-write.port.js";

/**
 * Delega na porta de entrada do módulo payable-entries (F6: as faturas já não escrevem em payable_entries).
 * Os contratos são iguais, por isso é a própria porta.
 */
export function payableEntriesWriteAdapter(port: InvoicePayablesPort): PayableEntryWritePort {
  return port;
}
