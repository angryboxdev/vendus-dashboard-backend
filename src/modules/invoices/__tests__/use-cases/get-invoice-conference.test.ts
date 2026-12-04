import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { GetInvoiceConferenceUseCase } from "../../application/use-cases/get-invoice-conference.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import type { LedgerPayable, PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import { FakeCostCenterCategoryReader } from "../fakes/fake-cost-center-category-reader.js";
import { FakeInvoiceAllocationRepository } from "../fakes/fake-invoice-allocation-repository.js";
import { FakeInvoiceLineRepository } from "../fakes/fake-invoice-line-repository.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";

const ORG = mintOrganizationId("org-test");

class FakeLedger implements PayablesLedgerReadPort {
  payables: LedgerPayable[] = [];
  invoiceAlloc = new Map<string, number>();
  async listActivePayables() {
    return this.payables;
  }
  async allocatedByEntity() {
    return { invoice: this.invoiceAlloc, payable: new Map<string, number>() };
  }
}

describe("GetInvoiceConferenceUseCase", () => {
  test("lê pelas portas do razão, usa a data civil da organização e devolve os nomes das categorias", async () => {
    const repo = new FakeInvoiceRepository();
    const ledger = new FakeLedger();
    const categories = new FakeCostCenterCategoryReader();
    categories.seedLookup({ id: "cat-merc", code: "MERC", name: "Mercadorias", financialType: null });
    const a = Invoice.create({ supplierName: "Makro", invoiceNumber: "FT 1", invoiceDate: new Date("2026-11-03"), dueDate: new Date("2026-12-03"), subtotalWithoutVat: 10_000, totalVat: 0, totalWithVat: 10_000, costCenterCategoryId: "cat-merc" });
    await repo.save(ORG, a);
    ledger.invoiceAlloc.set(a.id, 2_500);

    const uc = new GetInvoiceConferenceUseCase(repo, ledger, new FakeOrganizationIdentityRead(), categories, new FakeInvoiceLineRepository(), new FakeInvoiceAllocationRepository());
    const { report, categoryNames } = await uc.execute(ORG, new Date("2026-12-04T23:30:00Z")); // já é 4/12 em Lisboa

    expect(report.today).toBe("2026-12-04");
    expect(report.months).toHaveLength(1);
    expect(report.months[0]).toMatchObject({ month: "2026-11", legacyOpenCents: 7_500, newOpenCents: 7_500, states: { partially_paid: 1 } });
    expect(categoryNames.get("cat-merc")).toBe("Mercadorias");
  });
});
