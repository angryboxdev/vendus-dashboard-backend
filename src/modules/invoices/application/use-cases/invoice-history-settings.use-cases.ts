import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { InvalidInvoiceSettingsError, InvoiceNotFoundError } from "../../domain/errors.js";
import type { GetInvoiceHistoryPort, GetInvoiceSettingsPort, UpdateInvoiceSettingsPort } from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceAuditPort } from "../../domain/ports/out/invoice-audit.port.js";
import type { InvoiceBankLinksReadPort } from "../../domain/ports/out/invoice-bank-links-read.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { InvoiceSettings, InvoiceSettingsPatch, InvoiceSettingsRepositoryPort } from "../../domain/ports/out/invoice-settings.port.js";
import { buildInvoiceHistory, type HistoryEvent } from "../../domain/services/invoice-history.service.js";

/** Histórico da fatura (fase 2, B5): auditoria + banco + o que se reconstrói das faturas antigas. */
export class GetInvoiceHistoryUseCase implements GetInvoiceHistoryPort {
  constructor(
    private readonly invoiceRepo: Pick<InvoiceRepositoryPort, "findById">,
    private readonly audit: Pick<InvoiceAuditPort, "listForInvoice">,
    private readonly bankLinks: InvoiceBankLinksReadPort,
  ) {}

  async execute(organizationId: OrganizationId, invoiceId: string): Promise<HistoryEvent[]> {
    const invoice = await this.invoiceRepo.findById(organizationId, invoiceId);
    if (!invoice) throw new InvoiceNotFoundError(invoiceId);
    const [audits, bank] = await Promise.all([this.audit.listForInvoice(organizationId, invoiceId), this.bankLinks.listForInvoice(organizationId, invoiceId)]);
    return buildInvoiceHistory(invoice, audits, bank);
  }
}

/** Configurações › Faturas (fase 2, B6). */
export class GetInvoiceSettingsUseCase implements GetInvoiceSettingsPort {
  constructor(private readonly repo: InvoiceSettingsRepositoryPort) {}
  execute(organizationId: OrganizationId): Promise<InvoiceSettings> {
    return this.repo.get(organizationId);
  }
}

export class UpdateInvoiceSettingsUseCase implements UpdateInvoiceSettingsPort {
  constructor(private readonly repo: InvoiceSettingsRepositoryPort) {}
  async execute(organizationId: OrganizationId, patch: { autoConfirmWithQr?: unknown; newScreenEnabled?: unknown }, actor: string): Promise<InvoiceSettings> {
    const clean: InvoiceSettingsPatch = {};
    for (const key of ["autoConfirmWithQr", "newScreenEnabled"] as const) {
      const v = patch[key];
      if (v === undefined) continue;
      if (typeof v !== "boolean") throw new InvalidInvoiceSettingsError(`«${key}» tem de ser verdadeiro ou falso.`);
      clean[key] = v;
    }
    if (Object.keys(clean).length === 0) throw new InvalidInvoiceSettingsError("Nada para gravar.");
    return this.repo.save(organizationId, clean, actor);
  }
}
