import type { AccountStatementsCountPort, InvoicePaymentLinksPort } from "../in/supplier-statement-read.ports.js";

/** Onde o módulo lê o que os outros módulos pedem (mesmo contrato das portas de entrada). */
export type InvoicePaymentLinksStorePort = InvoicePaymentLinksPort;
export type AccountStatementsCountStorePort = AccountStatementsCountPort;
