import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { InvoiceReconciliationStatus } from "../../services/invoice-coverage.service.js";

/** Uma fatura (ou nota de crédito) e o que o banco cobre dela — pelas ligações da fatura e das parcelas ligadas. */
export interface InvoiceCoverageRow {
  invoiceId: string;
  /** Estado guardado da fatura (`paid`, `pending`…). Anuladas e rascunhos não vêm. */
  status: string;
  reconciliationStatus: string;
  totalWithVatCents: number;
  /** Soma (magnitude) das alocações de movimentos à fatura e às parcelas (`payable_entries`) ligadas a ela. */
  coveredCents: number;
}

/** Reparação do estado de conciliação (F5): leitura de toda a organização e escrita com comparação. */
export interface ReconciliationRepairPort {
  listInvoiceCoverage(organizationId: OrganizationId): Promise<InvoiceCoverageRow[]>;
  /** Muda só se o estado ainda for `from` (nada muda se alguém mexeu entretanto). `true` se mudou. */
  setReconciliationStatus(organizationId: OrganizationId, invoiceId: string, from: string, to: InvoiceReconciliationStatus): Promise<boolean>;
}
