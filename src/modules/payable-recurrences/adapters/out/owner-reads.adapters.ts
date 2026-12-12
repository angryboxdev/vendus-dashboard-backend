import type { InvoiceReadPort } from "../../domain/ports/out/invoice-read.port.js";
import type { BankMovementLinkReadPort } from "../../domain/ports/out/bank-movement-link-read.port.js";
import type { InvoiceAllocatedAmountReadPort } from "../../domain/ports/out/invoice-allocated-amount-read.port.js";
import type { EmployeeDirectoryReadPort } from "../../domain/ports/out/employee-directory-read.port.js";
import type { RecurrenceInvoiceReadPort } from "../../../invoices/domain/ports/in/recurrence-read.port.js";
import type { RecurrenceBankReadPort } from "../../../bank-statements/domain/ports/in/recurrence-read.port.js";
import type { EmployeeDirectoryPort } from "../../../people/domain/ports/in/employee-directory.port.js";

/**
 * F6b-5: faturas, banco e colaboradores lidos pelas portas de entrada dos donos (ligadas em `server.ts`),
 * nunca pelas tabelas. O SQL foi movido para cada módulo sem alterações.
 */

/** Faturas — módulo invoices (o contrato é o mesmo). */
export const invoicesReadAdapter = (port: RecurrenceInvoiceReadPort): InvoiceReadPort => port;

/** Colaboradores — módulo people (o contrato é o mesmo). */
export const peopleEmployeeDirectoryAdapter = (port: EmployeeDirectoryPort): EmployeeDirectoryReadPort => port;

/** Movimentos associados às ocorrências — módulo bank-statements. */
export class BankStatementsMovementLinkReadAdapter implements BankMovementLinkReadPort {
  constructor(private readonly bank: RecurrenceBankReadPort) {}

  findByOccurrenceIds(...args: Parameters<BankMovementLinkReadPort["findByOccurrenceIds"]>): ReturnType<BankMovementLinkReadPort["findByOccurrenceIds"]> {
    return this.bank.movementsByOccurrence(...args);
  }
}

/** Valor já ligado a cada fatura — módulo bank-statements. */
export class BankStatementsInvoiceAllocatedAmountAdapter implements InvoiceAllocatedAmountReadPort {
  constructor(private readonly bank: RecurrenceBankReadPort) {}

  findAllocatedAmounts(...args: Parameters<InvoiceAllocatedAmountReadPort["findAllocatedAmounts"]>): ReturnType<InvoiceAllocatedAmountReadPort["findAllocatedAmounts"]> {
    return this.bank.allocatedToInvoices(...args);
  }
}
