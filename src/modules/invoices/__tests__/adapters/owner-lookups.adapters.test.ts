import { describe, expect, it } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import {
  BankStatementsInvoiceLinksAdapter,
  BankStatementsReconciliationCleanupAdapter,
  FinancialBaseCategoryCatalogAdapter,
  FinancialBaseCategoryReaderAdapter,
  FinancialBaseOrganizationIdentityAdapter,
  FinancialBaseSupplierLookupAdapter,
  OwnersPayablesLedgerAdapter,
  PayableRecurrencesCategoryHintAdapter,
} from "../../adapters/out/owner-lookups.adapters.js";
import type { InvoiceLookupsPort } from "../../../financial-base/domain/ports/in/invoice-lookups.port.js";
import type { InvoiceBankAccessPort } from "../../../bank-statements/domain/ports/in/invoice-bank-access.port.js";
import type { PayableInvoiceSupportPort } from "../../../payable-entries/domain/ports/in/invoice-support.port.js";
import type { SupplierCategoryHintPort } from "../../../payable-recurrences/domain/ports/in/supplier-category-hint.port.js";

// Dados fictícios.
const org = mintOrganizationId("00000000-0000-4000-8000-000000000006");
const supplier = { id: "sup-1", name: "FORNECEDOR EXEMPLO", nif: "500000000" };

describe("Faturas leem e escrevem dados de outros módulos pelos donos (F6b-6)", () => {
  const calls: string[] = [];

  const lookups = {
    async categoryRules(o, id) { calls.push(`regras:${o}:${id}`); return null; },
    async categoriesByIds(o, ids) { calls.push(`categorias:${o}:${ids.join(",")}`); return []; },
    async categoryCatalog(o) { calls.push(`catalogo:${o}`); return []; },
    async supplierByNif(o, nif) { calls.push(`nif:${o}:${nif}`); return supplier; },
    async supplierById(o, id) { calls.push(`fornecedor:${o}:${id}`); return supplier; },
    async suppliersByName(o, q) { calls.push(`nome:${o}:${q}`); return [supplier]; },
    async allSuppliers(o) { calls.push(`todos:${o}`); return [supplier]; },
    async supplierForHint(o, id) { calls.push(`dica:${o}:${id}`); return null; },
    async organizationNif(o) { calls.push(`nif-org:${o}`); return "500000001"; },
    async organizationTimezone(o) { calls.push(`fuso:${o}`); return "Europe/Lisbon"; },
  } as InvoiceLookupsPort;

  const bank: InvoiceBankAccessPort = {
    async listLinksForInvoice(o, id) {
      calls.push(`ligacoes:${o}:${id}`);
      return [{ movementId: "mov-1", linkedAt: "2026-11-05T10:00:00Z", bookingDate: "2026-11-05", description: "TRF EXEMPLO", amountCents: -12_300 }];
    },
    async removeLinksForInvoice(o, id) { calls.push(`remover:${o}:${id}`); },
    async renumberLinksForInvoice(o, id, label) { calls.push(`renumerar:${o}:${id}:${label}`); },
    async allocatedByEntity(o) {
      calls.push(`alocado:${o}`);
      return { invoice: new Map([["inv-1", -12_300]]), payable: new Map() };
    },
  };

  const payables = {
    async listActivePayables(o: string) { calls.push(`contas:${o}`); return []; },
    async findObligationCandidates() { return []; },
  } as unknown as PayableInvoiceSupportPort;

  const hint: SupplierCategoryHintPort = {
    async forSupplier(o, id) { calls.push(`recorrencia:${o}:${id}`); return { categoryId: "cat-1", recurrenceName: "RENDA EXEMPLO" }; },
  };

  it("cada leitura chega ao dono certo e devolve o que ele devolve", async () => {
    calls.length = 0;
    await new FinancialBaseCategoryReaderAdapter(lookups).findById(org, "cat-1");
    await new FinancialBaseCategoryReaderAdapter(lookups).findManyByIds(org, ["cat-1", "cat-2"]);
    await new FinancialBaseCategoryCatalogAdapter(lookups).list(org);
    const sup = new FinancialBaseSupplierLookupAdapter(lookups);
    expect(await sup.findByNif(org, "500000000")).toEqual(supplier);
    expect(await sup.findById(org, "sup-1")).toEqual(supplier);
    expect(await sup.findByName(org, "FOR")).toEqual([supplier]);
    expect(await sup.findAll(org)).toEqual([supplier]);
    const identity = new FinancialBaseOrganizationIdentityAdapter(lookups);
    expect(await identity.getNif(org)).toBe("500000001");
    expect(await identity.getTimezone(org)).toBe("Europe/Lisbon");
    expect(await new BankStatementsInvoiceLinksAdapter(bank).listForInvoice(org, "inv-1")).toHaveLength(1);
    const ledger = new OwnersPayablesLedgerAdapter(payables, bank);
    await ledger.listActivePayables(org);
    expect((await ledger.allocatedByEntity(org)).invoice.get("inv-1")).toBe(-12_300);
    expect(await new PayableRecurrencesCategoryHintAdapter(hint).forSupplier(org, "sup-1")).toEqual({ categoryId: "cat-1", recurrenceName: "RENDA EXEMPLO" });

    expect(calls).toEqual([
      `regras:${org}:cat-1`,
      `categorias:${org}:cat-1,cat-2`,
      `catalogo:${org}`,
      `nif:${org}:500000000`,
      `fornecedor:${org}:sup-1`,
      `nome:${org}:FOR`,
      `todos:${org}`,
      `nif-org:${org}`,
      `fuso:${org}`,
      `ligacoes:${org}:inv-1`,
      `contas:${org}`,
      `alocado:${org}`,
      `recorrencia:${org}:sup-1`,
    ]);
  });

  it("fatura apagada ou renumerada: a escrita nas ligações do banco é feita pelo módulo bank-statements", async () => {
    calls.length = 0;
    const cleanup = new BankStatementsReconciliationCleanupAdapter(bank);
    await cleanup.removeLinksForInvoice(org, "inv-1");
    await cleanup.renumberLinksForInvoice(org, "inv-1", "FT 2026/9");
    expect(calls).toEqual([`remover:${org}:inv-1`, `renumerar:${org}:inv-1:FT 2026/9`]);
  });
});
