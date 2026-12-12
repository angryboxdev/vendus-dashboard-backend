import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId, type OrganizationId } from "../../../../kernel/organization-id.js";
import { ListPendingBankConfirmationsUseCase } from "../../application/use-cases/list-pending-bank-confirmations.use-case.js";
import { SuggestInvoicePaymentsUseCase } from "../../application/use-cases/suggest-invoice-payments.use-case.js";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import { BankStatementImport } from "../../domain/entities/bank-statement-import.js";
import type { CoverageAccount, CoverageAccountsReadPort } from "../../domain/ports/out/coverage-accounts-read.port.js";
import type { InvoiceMatchCandidate } from "../../domain/ports/out/invoice-match-read.port.js";
import type { MovementDaysReadPort } from "../../domain/ports/out/movement-days-read.port.js";
import { FakeBankMovementEntityLinkRepository } from "../fakes/fake-bank-movement-entity-link-repository.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { FakeBankStatementImportRepository } from "../fakes/fake-bank-statement-import-repository.js";
import { FakeInvoiceMatchRead } from "../fakes/fake-invoice-match-read.js";
import { FakeMovementMatchHint } from "../fakes/fake-movement-match-hint.js";

const ORG = mintOrganizationId("org-a");
const TODAY = "2026-12-20";

class FakeAccounts implements CoverageAccountsReadPort {
  constructor(public accounts: CoverageAccount[] = []) {}
  async listAccounts(_org: OrganizationId) { return this.accounts; }
}
class NoMovementDays implements MovementDaysReadPort {
  async listMovementDays() { return []; }
}

const paid = (id: string, o: Partial<InvoiceMatchCandidate> = {}): InvoiceMatchCandidate => ({
  id, supplierId: "sup-1", supplierName: "Fornecedor Exemplo", invoiceNumber: `FT ${id}`, totalWithVat: 12_000,
  invoiceDate: "2026-12-01", dueDate: "2027-01-31", paidAt: "2026-12-05", status: "paid", currency: "EUR",
  documentType: "invoice", reconciliationStatus: "pending_reconciliation", paymentChannel: "company_account", paymentMethod: null,
  paymentBankAccountId: null, ...o,
});
const statement = (bankAccountId: string, start: string, end: string) =>
  BankStatementImport.create({ bankAccountId, bankName: "Banco Fictício", accountNumber: "000111222", periodStart: new Date(`${start}T00:00:00Z`), periodEnd: new Date(`${end}T00:00:00Z`), sourceType: "csv", openingBalance: 0, closingBalance: 0 });
const debit = (hash: string, date: string, amount: number) =>
  BankMovement.create({ statementImportId: "st-1", bookingDate: new Date(`${date}T00:00:00Z`), valueDate: new Date(`${date}T00:00:00Z`), description: "TRF 123", amount, balanceAfter: 0, movementType: "debit", deduplicationHash: hash });

function setup(accounts: CoverageAccount[]) {
  const invoiceRead = new FakeInvoiceMatchRead();
  const links = new FakeBankMovementEntityLinkRepository();
  const movements = new FakeBankMovementRepository();
  const statements = new FakeBankStatementImportRepository();
  const suggest = new SuggestInvoicePaymentsUseCase(invoiceRead, links, movements, new FakeMovementMatchHint());
  const uc = new ListPendingBankConfirmationsUseCase(invoiceRead, links, suggest, statements, new FakeAccounts(accounts), new NoMovementDays());
  return { invoiceRead, movements, statements, uc };
}
const acc = (id: string): CoverageAccount => ({ id, bankId: "b1", label: id, type: "account", isActive: true });

describe("ListPendingBankConfirmationsUseCase (F4, D3/D4)", () => {
  it("movimento compatível → movement_found com a sugestão para confirmar com 1 clique", async () => {
    const { invoiceRead, movements, uc } = setup([acc("a1")]);
    invoiceRead.setcandidates(ORG, [paid("i1")]);
    const m = debit("h1", "2026-12-06", 12_000);
    await movements.saveBulk(ORG, [m]);

    const r = await uc.execute({ organizationId: ORG, today: TODAY });
    expect(r).toEqual([expect.objectContaining({ invoiceId: "i1", paidAt: "2026-12-05", openCents: 12_000, state: "movement_found", suggestions: [expect.objectContaining({ movementId: m.id })] })]);
  });

  it("extrato da conta indicada cobre a data e os dias seguintes, sem movimento → no_movement_in_statement", async () => {
    const { invoiceRead, statements, uc } = setup([acc("a1"), acc("a2")]);
    invoiceRead.setcandidates(ORG, [paid("i1", { paymentBankAccountId: "a1" })]);
    await statements.save(ORG, statement("a1", "2026-12-01", "2026-12-15"));

    const [item] = await uc.execute({ organizationId: ORG, today: TODAY });
    expect(item).toEqual(expect.objectContaining({ state: "no_movement_in_statement", suggestions: [] }));
  });

  it("sem conta indicada, uma conta sem extrato → ainda à espera", async () => {
    const { invoiceRead, statements, uc } = setup([acc("a1"), acc("a2")]);
    invoiceRead.setcandidates(ORG, [paid("i1")]);
    await statements.save(ORG, statement("a1", "2026-12-01", "2026-12-15"));

    const [item] = await uc.execute({ organizationId: ORG, today: TODAY });
    expect(item?.state).toBe("waiting_statement");
  });

  it("deixa de fora as pagas fora do banco e as do histórico", async () => {
    const { invoiceRead, uc } = setup([acc("a1")]);
    invoiceRead.setcandidates(ORG, [paid("cash", { paymentChannel: "off_bank" }), paid("old", { paidAt: "2026-11-20" })]);
    expect(await uc.execute({ organizationId: ORG, today: TODAY })).toEqual([]);
  });
});
