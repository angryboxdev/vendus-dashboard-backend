import { awaitsBankConfirmation } from "../../../../kernel/money/bank-confirmation.js";
import { normalizeBankDescription } from "../../domain/utils/bank-description.js";
import {
  isEligibleForPaymentSuggestions,
  suggestInvoicePayments,
  type InvoicePaymentSuggestion,
  type SuggestionInvoice,
} from "../../domain/services/invoice-payment-suggestions.service.js";
import type { BankMovementRepositoryPort } from "../../domain/ports/out/bank-movement-repository.port.js";
import type { BankMovementEntityLinkRepositoryPort } from "../../domain/ports/out/bank-movement-entity-link-repository.port.js";
import type { InvoiceMatchReadPort } from "../../domain/ports/out/invoice-match-read.port.js";
import type { MovementMatchHintPort } from "../../domain/ports/out/movement-match-hint.port.js";
import type { SuggestInvoicePaymentsPort, SuggestInvoicePaymentsQuery } from "../../domain/ports/in/bank-statement.ports.js";

const DAY = 86_400_000;
const MAX_INVOICES = 200;

/**
 * «Possíveis pagamentos no banco» para as faturas pedidas: as com mais de 30 dias de atraso e as
 * «Paga · a confirmar no banco» (pagas à mão pela conta da empresa, à espera do extrato — D3).
 * Só leitura: confirmar uma sugestão = conciliar o movimento pelo caminho normal (reconcile).
 */
export class SuggestInvoicePaymentsUseCase implements SuggestInvoicePaymentsPort {
  constructor(
    private readonly invoiceRead: InvoiceMatchReadPort,
    private readonly linkRepo: BankMovementEntityLinkRepositoryPort,
    private readonly movementRepo: BankMovementRepositoryPort,
    private readonly hint: MovementMatchHintPort,
  ) {}

  async execute(query: SuggestInvoicePaymentsQuery): Promise<Record<string, InvoicePaymentSuggestion[]>> {
    const { organizationId, today } = query;
    const ids = [...new Set(query.invoiceIds)].slice(0, MAX_INVOICES);
    if (ids.length === 0) return {};

    const [invoices, links] = await Promise.all([
      this.invoiceRead.findByIds(organizationId, ids),
      this.linkRepo.findByEntityIds(organizationId, "invoice", ids),
    ]);
    const allocated = new Map<string, number>();
    for (const l of links) allocated.set(l.entityId, (allocated.get(l.entityId) ?? 0) + l.allocatedAmountCents);

    const eligible: SuggestionInvoice[] = [];
    for (const inv of invoices) {
      const totalCents = Math.abs(inv.totalWithVat);
      const openCents = Math.max(0, totalCents - Math.abs(allocated.get(inv.id) ?? 0));
      const paidAt = inv.paidAt ? inv.paidAt.slice(0, 10) : null;
      if (inv.status === "paid") {
        // Paga à mão: só interessa se ainda espera pelo extrato (nunca as pagas fora do banco nem o histórico).
        const awaiting = awaitsBankConfirmation({
          status: inv.status, documentType: inv.documentType, paidAt, invoiceDate: inv.invoiceDate,
          paymentChannel: inv.paymentChannel ?? null, paymentMethod: inv.paymentMethod ?? null, openCents,
        });
        if (!awaiting) continue;
        eligible.push({ id: inv.id, supplierId: inv.supplierId, supplierName: inv.supplierName, invoiceDate: inv.invoiceDate, dueDate: inv.dueDate, paidAt: paidAt ?? inv.invoiceDate, totalCents, openCents, currency: inv.currency });
        continue;
      }
      if (!isEligibleForPaymentSuggestions({ dueDate: inv.dueDate, openCents, documentType: inv.documentType }, today)) continue;
      eligible.push({ id: inv.id, supplierId: inv.supplierId, supplierName: inv.supplierName, invoiceDate: inv.invoiceDate, dueDate: inv.dueDate, totalCents, openCents, currency: inv.currency });
    }
    if (eligible.length === 0) return {};

    const earliest = eligible.reduce((min, i) => (i.invoiceDate < min ? i.invoiceDate : min), eligible[0]!.invoiceDate);
    const from = new Date(Date.parse(`${earliest}T00:00:00Z`) - 3 * DAY);
    const to = new Date(Date.parse(`${today}T00:00:00Z`) + DAY);
    const movements = await this.movementRepo.findDebitsWithoutDocument(organizationId, from, to);

    // Só vale a pena perguntar a pista (fornecedor aprendido) aos movimentos com um valor que interessa.
    const near = movements.filter((m) => eligible.some((i) => Math.abs(i.openCents - m.amount) <= 100));
    const hints = new Map<string, string | null>();
    await Promise.all(
      near.map(async (m) => {
        const desc = normalizeBankDescription(m.description);
        hints.set(m.id, desc.length > 0 ? await this.hint.findSupplierByDescription(organizationId, desc) : null);
      }),
    );

    return suggestInvoicePayments(
      eligible,
      near.map((m) => ({ id: m.id, bookingDate: m.bookingDate, description: m.description, amount: m.amount, currency: m.currency })),
      (id) => hints.get(id) ?? null,
    );
  }
}
