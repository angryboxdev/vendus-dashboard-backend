import type { SetInvoiceReconciliationStatusPort } from "../in/bank-payment.ports.js";

/** Gravação do `reconciliation_status` na tabela `invoices` (mesmas operações da porta de entrada). */
export type InvoiceReconciliationStatusStorePort = SetInvoiceReconciliationStatusPort;
