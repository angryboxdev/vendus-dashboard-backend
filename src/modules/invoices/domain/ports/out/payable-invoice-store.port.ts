import type { PayableInvoiceReadPort } from "../in/payable-read.port.js";

/** Onde o módulo lê a fatura pedida pelas contas a pagar (mesmo contrato da porta de entrada). */
export type PayableInvoiceStorePort = PayableInvoiceReadPort;
