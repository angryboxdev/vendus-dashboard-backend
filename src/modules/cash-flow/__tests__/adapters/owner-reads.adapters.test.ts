import { describe, expect, it } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { OwnersBankBalanceReadAdapter, OwnersExpenseSourceReadAdapter } from "../../adapters/out/owner-reads.adapters.js";
import type { BankMovementFinanceReadPort } from "../../../bank-statements/domain/ports/in/finance-read.port.js";
import type { InvoiceCategoryDataDto, InvoiceFinanceReadPort } from "../../../invoices/domain/ports/in/finance-read.ports.js";

// Dados fictícios.
const org = mintOrganizationId("00000000-0000-4000-8000-000000000002");

const category = (label: string): InvoiceCategoryDataDto => ({
  mode: "simple", groupId: "g-1", categoryId: "c-1", netRatio: 0.8, allocations: [], lines: [], date: "2026-11-05", label,
});

const invoices: InvoiceFinanceReadPort = {
  async categoryData(_o, ids) { return new Map(ids.filter((id) => id !== "sem-dados").map((id) => [id, category(id)])); },
  async unpaidInPeriod() { return [{ id: "inv-a", totalCents: 10_000 }, { id: "inv-b", totalCents: 5_000 }, { id: "sem-dados", totalCents: 900 }]; },
  async recentNetRatios() { return new Map(); },
};

const movements = (over: Partial<BankMovementFinanceReadPort> = {}): BankMovementFinanceReadPort => ({
  async listDebits() { return []; },
  async listCredits() { return []; },
  async allocatedToInvoices() { return new Map([["inv-a", 4_000], ["inv-b", 4_999]]); },
  async lastDayMovements() { return null; },
  ...over,
});

describe("cash-flow lê pelos donos (F6b-3)", () => {
  it("faturas por pagar: o que falta depois das ligações do banco; ignora ≤ 1 cêntimo e sem dados", async () => {
    const adapter = new OwnersExpenseSourceReadAdapter({
      invoices, movements: movements(),
      payables: { async findByIds() { return []; } },
      occurrences: { async findByIds() { return []; } },
    });
    const unpaid = await adapter.unpaidInvoices(org, "2026-11-01", "2026-11-30");
    expect(unpaid).toEqual([{ id: "inv-a", totalCents: 6_000, data: category("inv-a") }]);
  });

  it("documentos conciliados: faturas das contas a pagar e das ocorrências também entram; contrato dá a categoria", async () => {
    const adapter = new OwnersExpenseSourceReadAdapter({
      invoices, movements: movements(),
      payables: { async findByIds() { return [{ id: "p-1", invoiceId: "inv-p", costCenterId: "g-2" }]; } },
      occurrences: {
        async findByIds() {
          return [{ id: "o-1", invoiceId: "inv-o", groupId: "g-3", categoryId: "c-3", period: "2026-11", label: "Renda", recurrenceId: "r-1" }];
        },
      },
    });
    const sources = await adapter.load(org, { invoiceIds: ["inv-1"], payableIds: ["p-1"], occurrenceIds: ["o-1"] });
    expect([...sources.invoices.keys()].sort()).toEqual(["inv-1", "inv-o", "inv-p"]);
    expect(sources.payables.get("p-1")).toEqual({ invoiceId: "inv-p", groupId: "g-2" });
    expect(sources.occurrences.get("o-1")).toEqual({ invoiceId: "inv-o", groupId: "g-3", categoryId: "c-3", period: "2026-11", label: "Renda", recurrenceId: "r-1" });
  });

  it("saldos: cartões de crédito fora; sem movimentos → null; saldo do fim do dia pelos movimentos do banco", async () => {
    const adapter = new OwnersBankBalanceReadAdapter(
      {
        async execute() {
          return [
            { id: "acc-1", nickname: "Ordem", type: "checking", bankName: "Banco Exemplo" },
            { id: "cc-1", nickname: "Cartão", type: "credit_card", bankName: "Banco Exemplo" },
          ];
        },
      },
      movements({
        async lastDayMovements(_o, _acc, _date, inclusive) {
          return inclusive ? [{ signedCents: -1_000, balanceAfterCents: 50_000 }] : null;
        },
      }),
    );
    const balances = await adapter.balances(org, "2026-11-01", "2026-11-30");
    expect(balances).toEqual([{ accountId: "acc-1", bankName: "Banco Exemplo", accountName: "Ordem", openingCents: null, closingCents: 50_000 }]);
  });
});
