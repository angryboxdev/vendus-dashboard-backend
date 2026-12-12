import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Pagar a fatura associada a uma ocorrência (ligado em server.ts ao «Registar pagamento» do módulo
 * invoices). Uma ocorrência com fatura não tem pagamento próprio: a fatura manda e a ocorrência acompanha
 * (CONTEXT.md «Estado de pagamento»; ADR-0047 — só o domínio das faturas muda o estado de pagamento).
 */
export interface OccurrenceInvoicePaymentPort {
  payInvoice(
    organizationId: OrganizationId,
    input: {
      invoiceId: string;
      paidAt: string; // YYYY-MM-DD
      /** Conta da empresa → a confirmar no banco; meio sem extrato → paga fora do banco. */
      channel: "company_account" | "off_bank";
      bankAccountId: string | null;
      paymentMethod: string | null;
      paymentNotes: string | null;
    },
  ): Promise<void>;
}
