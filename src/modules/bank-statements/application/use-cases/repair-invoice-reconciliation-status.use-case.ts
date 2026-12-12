import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { expectedReconciliationStatus, invoiceCoverage, type InvoiceReconciliationStatus } from "../../domain/services/invoice-coverage.service.js";
import type { ReconciliationRepairPort } from "../../domain/ports/out/reconciliation-repair.port.js";

export interface ReconciliationStatusChange {
  invoiceId: string;
  from: string;
  to: InvoiceReconciliationStatus;
  /** Gravado (só com `apply`; `false` se o estado mudou entretanto). */
  applied: boolean;
}

/**
 * F5 do Financeiro interligado: põe o `reconciliation_status` de cada fatura de acordo com as ligações
 * reais ao banco (`expectedReconciliationStatus`). A seco por omissão; com `apply` grava, fatura a fatura,
 * só se o estado ainda for o lido. Não mexe no pagamento (estado «paga», datas): só no estado de conciliação.
 */
export class RepairInvoiceReconciliationStatusUseCase {
  constructor(private readonly repair: ReconciliationRepairPort) {}

  async execute(input: { organizationId: OrganizationId; apply: boolean }): Promise<{ checked: number; changes: ReconciliationStatusChange[] }> {
    const rows = await this.repair.listInvoiceCoverage(input.organizationId);
    const changes: ReconciliationStatusChange[] = [];
    for (const r of rows) {
      const to = expectedReconciliationStatus(invoiceCoverage(r.coveredCents, r.totalWithVatCents), r.status === "paid");
      if (r.reconciliationStatus === to) continue;
      const applied = input.apply ? await this.repair.setReconciliationStatus(input.organizationId, r.invoiceId, r.reconciliationStatus, to) : false;
      changes.push({ invoiceId: r.invoiceId, from: r.reconciliationStatus, to, applied });
    }
    return { checked: rows.length, changes };
  }
}
