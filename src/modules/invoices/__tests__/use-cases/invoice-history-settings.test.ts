import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { GetInvoiceHistoryUseCase, GetInvoiceSettingsUseCase, UpdateInvoiceSettingsUseCase } from "../../application/use-cases/invoice-history-settings.use-cases.js";
import { MarkInvoicePaidUseCase } from "../../application/use-cases/mark-invoice-paid.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvalidInvoiceSettingsError, InvoiceNotFoundError } from "../../domain/errors.js";
import type { InvoiceBankLinksReadPort } from "../../domain/ports/out/invoice-bank-links-read.port.js";
import { DEFAULT_INVOICE_SETTINGS, type InvoiceSettings, type InvoiceSettingsRepositoryPort } from "../../domain/ports/out/invoice-settings.port.js";
import { FakeInvoiceAudit } from "../fakes/fake-invoice-audit.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeOccurrenceSync } from "../fakes/fake-occurrence-sync.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";

const ORG = mintOrganizationId("org-test");
const noBank: InvoiceBankLinksReadPort = { listForInvoice: async () => [] };

class FakeSettings implements InvoiceSettingsRepositoryPort {
  stored = new Map<string, InvoiceSettings>();
  async get(org: string) {
    return this.stored.get(org) ?? DEFAULT_INVOICE_SETTINGS;
  }
  async save(org: string, s: { autoConfirmWithQr?: boolean; newScreenEnabled?: boolean }, actor: string) {
    const v = { ...(this.stored.get(org) ?? DEFAULT_INVOICE_SETTINGS), ...s, updatedAt: "2026-12-04T10:00:00.000Z", updatedBy: actor };
    this.stored.set(org, v);
    return v;
  }
}

describe("Fase 2 — histórico e Configurações › Faturas", () => {
  it("pagamentos à mão ficam na auditoria e aparecem no histórico com o autor", async () => {
    const repo = new FakeInvoiceRepository();
    const audit = new FakeInvoiceAudit();
    const inv = Invoice.create({ supplierName: "EDP", invoiceNumber: "FT 9", invoiceDate: new Date("2026-11-01"), subtotalWithoutVat: 10_000, totalVat: 0, totalWithVat: 10_000 });
    await repo.save(ORG, inv);
    const pay = new MarkInvoicePaidUseCase(repo, new FakePayableEntryWrite(), new FakeOccurrenceSync(), undefined, audit);
    await pay.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-11-10", amountCents: 4_000, channel: "company_account", actor: "ana@exemplo.pt" });
    await pay.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-11-20", channel: "company_account", actor: "rui@exemplo.pt" });

    const history = await new GetInvoiceHistoryUseCase(repo, audit, noBank).execute(ORG, inv.id);
    expect(history.filter((e) => e.kind === "payment").map((e) => [e.label, e.by])).toEqual([
      ["Pagamento parcial de 40,00 € registado (conta da empresa) a 10/11/2026", "ana@exemplo.pt"],
      ["Pagamento registado (conta da empresa) a 20/11/2026", "rui@exemplo.pt"],
    ]);
    // Sem «create» na auditoria (criada diretamente no repositório): a entrada é reconstruída.
    expect(history.find((e) => e.kind === "received")).toMatchObject({ reconstructed: true, by: null });
  });

  it("histórico de uma fatura que não existe → InvoiceNotFoundError", async () => {
    await expect(new GetInvoiceHistoryUseCase(new FakeInvoiceRepository(), new FakeInvoiceAudit(), noBank).execute(ORG, "nada")).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });

  it("definições: por defeito desligado; gravar com autor; só aceita verdadeiro/falso", async () => {
    const repo = new FakeSettings();
    expect(await new GetInvoiceSettingsUseCase(repo).execute(ORG)).toEqual(DEFAULT_INVOICE_SETTINGS);
    const update = new UpdateInvoiceSettingsUseCase(repo);
    expect(await update.execute(ORG, { autoConfirmWithQr: true }, "ana@exemplo.pt")).toMatchObject({ autoConfirmWithQr: true, updatedBy: "ana@exemplo.pt" });
    expect((await new GetInvoiceSettingsUseCase(repo).execute(ORG)).autoConfirmWithQr).toBe(true);
    await expect(update.execute(ORG, { autoConfirmWithQr: "sim" }, "x")).rejects.toBeInstanceOf(InvalidInvoiceSettingsError);
    await expect(update.execute(ORG, {}, "x")).rejects.toBeInstanceOf(InvalidInvoiceSettingsError);
    // Interruptor do novo ecrã (fase 4): só ele muda; a confirmação automática fica como estava.
    expect(await update.execute(ORG, { newScreenEnabled: true }, "rui@exemplo.pt")).toMatchObject({ newScreenEnabled: true, autoConfirmWithQr: true });
  });
});
