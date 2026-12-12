import type { InvoicePayablesPort } from "../in/invoice-payables.port.js";

/** Gravação das contas a pagar das faturas (o mesmo contrato da porta de entrada; o adapter faz o SQL). */
export type InvoicePayablesStorePort = InvoicePayablesPort;
