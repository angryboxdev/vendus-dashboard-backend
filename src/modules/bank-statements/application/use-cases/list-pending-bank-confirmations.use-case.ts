import { awaitsBankConfirmation, HISTORICAL_CUTOFF } from "../../../../kernel/money/bank-confirmation.js";
import { bankConfirmationState, confirmationWindow, type ConfirmationAccountCoverage } from "../../domain/services/bank-confirmation-status.service.js";
import type { BankMovementEntityLinkRepositoryPort } from "../../domain/ports/out/bank-movement-entity-link-repository.port.js";
import type { BankStatementImportRepositoryPort } from "../../domain/ports/out/bank-statement-import-repository.port.js";
import type { CoverageAccountsReadPort } from "../../domain/ports/out/coverage-accounts-read.port.js";
import type { InvoiceMatchReadPort } from "../../domain/ports/out/invoice-match-read.port.js";
import type { MovementDaysReadPort } from "../../domain/ports/out/movement-days-read.port.js";
import type {
  ListPendingBankConfirmationsPort,
  ListPendingBankConfirmationsQuery,
  PendingBankConfirmationDto,
  SuggestInvoicePaymentsPort,
} from "../../domain/ports/in/bank-statement.ports.js";

/**
 * «A confirmar no banco» (F4 do Financeiro interligado, D3/D4): as faturas pagas à mão pela conta da
 * empresa que o extrato ainda não confirmou, com os movimentos compatíveis (para confirmar com 1 clique)
 * ou o aviso de que o extrato já cobre a data e não há movimento. Só leitura; nunca concilia sozinho.
 */
export class ListPendingBankConfirmationsUseCase implements ListPendingBankConfirmationsPort {
  constructor(
    private readonly invoiceRead: InvoiceMatchReadPort,
    private readonly linkRepo: BankMovementEntityLinkRepositoryPort,
    private readonly suggest: SuggestInvoicePaymentsPort,
    private readonly statements: Pick<BankStatementImportRepositoryPort, "findAll">,
    private readonly accounts: CoverageAccountsReadPort,
    private readonly movementDays: MovementDaysReadPort,
  ) {}

  async execute({ organizationId, today }: ListPendingBankConfirmationsQuery): Promise<PendingBankConfirmationDto[]> {
    const candidates = await this.invoiceRead.findAwaitingBankConfirmation(organizationId, HISTORICAL_CUTOFF);
    if (candidates.length === 0) return [];
    const links = await this.linkRepo.findByEntityIds(organizationId, "invoice", candidates.map((c) => c.id));
    const allocated = new Map<string, number>();
    for (const l of links) allocated.set(l.entityId, (allocated.get(l.entityId) ?? 0) + Math.abs(l.allocatedAmountCents));

    const pending = candidates
      .map((inv) => {
        const paidAt = (inv.paidAt ?? inv.invoiceDate).slice(0, 10);
        const openCents = Math.max(0, Math.abs(inv.totalWithVat) - (allocated.get(inv.id) ?? 0));
        return { inv, paidAt, openCents };
      })
      .filter(({ inv, paidAt, openCents }) =>
        awaitsBankConfirmation({
          status: inv.status, documentType: inv.documentType, paidAt, invoiceDate: inv.invoiceDate,
          paymentChannel: inv.paymentChannel ?? null, paymentMethod: inv.paymentMethod ?? null, openCents,
        }),
      );
    if (pending.length === 0) return [];

    const from = pending.reduce((min, p) => (p.paidAt < min ? p.paidAt : min), pending[0]!.paidAt);
    const to = pending.reduce((max, p) => {
      const end = confirmationWindow(p.paidAt).to;
      return end > max ? end : max;
    }, from);
    const [suggestions, accounts, statements, days] = await Promise.all([
      this.suggest.execute({ organizationId, invoiceIds: pending.map((p) => p.inv.id), today }),
      this.accounts.listAccounts(organizationId),
      this.statements.findAll(organizationId),
      this.movementDays.listMovementDays(organizationId, from, to),
    ]);

    const coverageOf = new Map<string, ConfirmationAccountCoverage>();
    for (const a of accounts) coverageOf.set(a.id, { periods: [], movementDays: [] });
    for (const s of statements) if (s.bankAccountId) coverageOf.get(s.bankAccountId)?.periods.push({ start: s.periodStart, end: s.periodEnd });
    for (const d of days) coverageOf.get(d.bankAccountId)?.movementDays.push(d.date);
    const activeAccountIds = accounts.filter((a) => a.isActive).map((a) => a.id);

    return pending.map(({ inv, paidAt, openCents }) => {
      const found = suggestions[inv.id] ?? [];
      // A conta indicada ao pagar; sem ela, o pagamento pode ter saído de qualquer conta ativa.
      const accountIds = inv.paymentBankAccountId && coverageOf.has(inv.paymentBankAccountId) ? [inv.paymentBankAccountId] : activeAccountIds;
      const state = bankConfirmationState({
        paidAt,
        hasCompatibleMovement: found.length > 0,
        accounts: accountIds.map((id) => coverageOf.get(id)!),
      });
      return { invoiceId: inv.id, supplierId: inv.supplierId, supplierName: inv.supplierName, invoiceNumber: inv.invoiceNumber, paidAt, openCents, state, suggestions: found };
    });
  }
}
