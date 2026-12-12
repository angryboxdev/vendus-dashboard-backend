import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId, type OrganizationId } from "../../../../kernel/organization-id.js";
import { RepairInvoiceReconciliationStatusUseCase } from "../../application/use-cases/repair-invoice-reconciliation-status.use-case.js";
import type { InvoiceCoverageRow, ReconciliationRepairPort } from "../../domain/ports/out/reconciliation-repair.port.js";
import { expectedReconciliationStatus } from "../../domain/services/invoice-coverage.service.js";

const ORG = mintOrganizationId("org-a");

class FakeRepair implements ReconciliationRepairPort {
  constructor(public rows: InvoiceCoverageRow[]) {}
  async listInvoiceCoverage(_org: OrganizationId) { return this.rows; }
  async setReconciliationStatus(_org: OrganizationId, id: string, from: string, to: string) {
    const r = this.rows.find((x) => x.invoiceId === id && x.reconciliationStatus === from);
    if (!r) return false;
    r.reconciliationStatus = to;
    return true;
  }
}
const row = (invoiceId: string, o: Partial<InvoiceCoverageRow>): InvoiceCoverageRow => ({ invoiceId, status: "paid", reconciliationStatus: "reconciled", totalWithVatCents: 10_000, coveredCents: 0, ...o });

describe("expectedReconciliationStatus", () => {
  it("coberta / em parte / sem banco (paga à mão ou por pagar)", () => {
    expect(expectedReconciliationStatus("full", false)).toBe("reconciled");
    expect(expectedReconciliationStatus("partial", true)).toBe("partially_reconciled");
    expect(expectedReconciliationStatus("none", true)).toBe("pending_reconciliation");
    expect(expectedReconciliationStatus("none", false)).toBe("none");
  });
});

describe("RepairInvoiceReconciliationStatusUseCase (F5)", () => {
  const fixture = () => new FakeRepair([
    row("sem-ligacoes", {}),                                             // reconciled sem banco → pending_reconciliation
    row("pela-parcela", { coveredCents: 10_000 }),                       // coberta pela parcela → fica
    row("reaberta", { status: "pending", reconciliationStatus: "pending_reconciliation" }), // → none
    row("nc", { totalWithVatCents: -5_000, coveredCents: 2_000, reconciliationStatus: "reconciled" }), // → partially
  ]);

  it("a seco: lista as mudanças sem gravar", async () => {
    const repo = fixture();
    const r = await new RepairInvoiceReconciliationStatusUseCase(repo).execute({ organizationId: ORG, apply: false });
    expect(r.checked).toBe(4);
    expect(r.changes).toEqual([
      { invoiceId: "sem-ligacoes", from: "reconciled", to: "pending_reconciliation", applied: false },
      { invoiceId: "reaberta", from: "pending_reconciliation", to: "none", applied: false },
      { invoiceId: "nc", from: "reconciled", to: "partially_reconciled", applied: false },
    ]);
    expect(repo.rows[0]!.reconciliationStatus).toBe("reconciled");
  });

  it("com apply grava, e uma segunda passagem já não tem nada a mudar", async () => {
    const repo = fixture();
    const uc = new RepairInvoiceReconciliationStatusUseCase(repo);
    const r = await uc.execute({ organizationId: ORG, apply: true });
    expect(r.changes.every((c) => c.applied)).toBe(true);
    expect((await uc.execute({ organizationId: ORG, apply: false })).changes).toEqual([]);
  });
});
