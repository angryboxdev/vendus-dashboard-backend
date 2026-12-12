import { describe, expect, it } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { InvoicesReconciliationWriteAdapter } from "../../adapters/out/invoices-reconciliation-write.adapter.js";
import { SetInvoiceReconciliationStatusUseCase } from "../../../invoices/application/use-cases/set-invoice-reconciliation-status.use-case.js";
import type { InvoiceReconciliationStatusValue } from "../../../invoices/domain/ports/in/bank-payment.ports.js";
import type { InvoiceReconciliationStatusStorePort } from "../../../invoices/domain/ports/out/invoice-reconciliation-status-store.port.js";

/** Fake da tabela: reproduz a regra do adapter SQL (sem ligações: paga → a confirmar; por pagar → nenhum). */
class FakeStatusStore implements InvoiceReconciliationStatusStorePort {
  readonly rows = new Map<string, { status: string; reconciliation: string }>();
  async markReconciled(_o: unknown, id: string) { this.rows.get(id)!.reconciliation = "reconciled"; }
  async markPartiallyReconciled(_o: unknown, id: string) { this.rows.get(id)!.reconciliation = "partially_reconciled"; }
  async markUnreconciled(_o: unknown, id: string) {
    const r = this.rows.get(id)!;
    r.reconciliation = r.status === "paid" ? "pending_reconciliation" : "none";
  }
  async setIfCurrent(_o: unknown, id: string, from: string, to: InvoiceReconciliationStatusValue) {
    const r = this.rows.get(id);
    if (!r || r.reconciliation !== from) return false;
    r.reconciliation = to;
    return true;
  }
}

const org = mintOrganizationId("00000000-0000-4000-8000-000000000001");

function setup() {
  const store = new FakeStatusStore();
  store.rows.set("paga", { status: "paid", reconciliation: "none" });
  store.rows.set("por-pagar", { status: "pending", reconciliation: "reconciled" });
  const useCase = new SetInvoiceReconciliationStatusUseCase(store);
  return { store, useCase, adapter: new InvoicesReconciliationWriteAdapter(useCase) };
}

describe("estado de conciliação escrito pelo módulo invoices (F6b-1)", () => {
  it("conciliar e conciliar em parte chegam à tabela pela porta das faturas", async () => {
    const { store, adapter } = setup();
    await adapter.markReconciled(org, "paga", new Date("2026-12-10"));
    expect(store.rows.get("paga")!.reconciliation).toBe("reconciled");
    await adapter.markPartiallyReconciled(org, "por-pagar");
    expect(store.rows.get("por-pagar")!.reconciliation).toBe("partially_reconciled");
  });

  it("anular: paga fica a confirmar no banco, por pagar fica sem banco (igual ao SQL antigo)", async () => {
    const { store, adapter } = setup();
    await adapter.markUnreconciled(org, "paga");
    await adapter.markUnreconciled(org, "por-pagar");
    expect(store.rows.get("paga")!.reconciliation).toBe("pending_reconciliation");
    expect(store.rows.get("por-pagar")!.reconciliation).toBe("none");
  });

  it("reparação: compare-and-set só grava se o estado atual for o esperado", async () => {
    const { store, useCase } = setup();
    expect(await useCase.setIfCurrent(org, "paga", "reconciled", "pending_reconciliation")).toBe(false);
    expect(store.rows.get("paga")!.reconciliation).toBe("none");
    expect(await useCase.setIfCurrent(org, "paga", "none", "pending_reconciliation")).toBe(true);
    expect(store.rows.get("paga")!.reconciliation).toBe("pending_reconciliation");
  });
});
