import type { Router } from "express";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import { SupabasePayableEntryRepository } from "./adapters/out/supabase-payable-entry.repository.js";
import { InvoicesInvoiceGatewayAdapter } from "./adapters/out/invoices-invoice-gateway.adapter.js";
import type { MarkInvoicePaidPort } from "../invoices/domain/ports/in/invoice.ports.js";
import type { PayableInvoiceReadPort } from "../invoices/domain/ports/in/payable-read.port.js";
import { CreatePayableEntryUseCase } from "./application/use-cases/create-payable-entry.use-case.js";
import { UpdatePayableEntryUseCase } from "./application/use-cases/update-payable-entry.use-case.js";
import { MarkPayableAsPaidUseCase } from "./application/use-cases/mark-payable-as-paid.use-case.js";
import { CancelPayableEntryUseCase } from "./application/use-cases/cancel-payable-entry.use-case.js";
import { ListPayableEntriesUseCase } from "./application/use-cases/list-payable-entries.use-case.js";
import { GetPayableEntryUseCase } from "./application/use-cases/get-payable-entry.use-case.js";
import { DeletePayableEntryUseCase } from "./application/use-cases/delete-payable-entry.use-case.js";
import { GetPayableSummaryUseCase } from "./application/use-cases/get-payable-summary.use-case.js";
import { GetPayableCalendarUseCase } from "./application/use-cases/get-payable-calendar.use-case.js";
import { createPayableEntryRouter } from "./adapters/in/payable-entry.controller.js";
import type { GetPayableSummaryPort } from "./domain/ports/in/payable-entry.ports.js";
import type { InvoicePayablesPort } from "./domain/ports/in/invoice-payables.port.js";
import { InvoicePayablesUseCase } from "./application/use-cases/invoice-payables.use-case.js";
import { SupabaseInvoicePayablesAdapter } from "./adapters/out/supabase-invoice-payables.adapter.js";

import type { PayableFinanceReadPort } from "./domain/ports/in/finance-read.port.js";
import type { PayableBankMatchReadPort } from "./domain/ports/in/bank-match-read.port.js";
import type { PayableInvoiceSupportPort } from "./domain/ports/in/invoice-support.port.js";
import { PayableInvoiceSupportUseCase } from "./application/use-cases/payable-invoice-support.use-case.js";
import { SupabasePayableInvoiceSupportAdapter } from "./adapters/out/supabase-payable-invoice-support.adapter.js";
import { PayableBankMatchReadUseCase } from "./application/use-cases/payable-bank-match-read.use-case.js";
import { SupabasePayableBankMatchReadAdapter } from "./adapters/out/supabase-payable-bank-match-read.adapter.js";
import { PayableFinanceReadUseCase } from "./application/use-cases/payable-finance-read.use-case.js";
import { SupabasePayableFinanceReadAdapter } from "./adapters/out/supabase-payable-finance-read.adapter.js";

export interface PayableEntriesModule {
  router: Router;
  /** Módulo cash-flow (D10): valor a pagar e em atraso no painel «Para tratar». */
  getPayableSummary: GetPayableSummaryPort;
  /** Módulo cash-flow: fatura e centro de custo das contas a pagar conciliadas (F6b-3). */
  payableFinanceRead: PayableFinanceReadPort;
}

/**
 * Composition root do módulo payable-entries (spec B2 ticket 05 — segue o
 * padrão estabelecido pelo piloto `bank-accounts`, ver a secção Ports do
 * README deste módulo).
 *
 * Único lugar que conhece as implementações concretas dos adapters. Os
 * adapters não constroem o seu próprio `ScopedQuery`: recebem aqui o
 * factory `createScopedQuery` (D2) e constroem um helper escopado por
 * chamada. Todos os use cases e o domínio operam apenas contra interfaces
 * (ports).
 */
/**
 * Contas a pagar das faturas, para o módulo invoices (F6). À parte do módulo porque é criado antes das
 * faturas no `server.ts` (o módulo completo precisa de `markInvoicePaid`, que vem das faturas).
 */
/**
 * Leituras das contas a pagar para a conciliação bancária (F6b-4). À parte do módulo pelo mesmo motivo de
 * `createInvoicePayables`: o bank-statements e os comandos precisam dela sem o módulo completo.
 */
export function createPayableBankMatchRead(): PayableBankMatchReadPort {
  return new PayableBankMatchReadUseCase(new SupabasePayableBankMatchReadAdapter(createScopedQuery));
}

/** Razão e candidatas a «mesma obrigação» para o módulo invoices (F6b-6; criado antes deste no `server.ts`). */
export function createPayableInvoiceSupport(): PayableInvoiceSupportPort {
  return new PayableInvoiceSupportUseCase(new SupabasePayableInvoiceSupportAdapter(createScopedQuery));
}

export function createInvoicePayables(): InvoicePayablesPort {
  return new InvoicePayablesUseCase(new SupabaseInvoicePayablesAdapter(createScopedQuery));
}

/**
 * `invoiceRead`: a fatura ligada vem do módulo invoices (F6b-7) — este módulo só lê `payable_entries`.
 */
export function createPayableEntriesModule(markInvoicePaid: MarkInvoicePaidPort, invoiceRead: PayableInvoiceReadPort): PayableEntriesModule {
  // Adapters de saída
  const payableRepo = new SupabasePayableEntryRepository(createScopedQuery);
  const invoiceGateway = new InvoicesInvoiceGatewayAdapter(invoiceRead, markInvoicePaid);
  const getPayableSummary = new GetPayableSummaryUseCase(payableRepo);

  // Use cases
  const router = createPayableEntryRouter({
    createPayableEntry: new CreatePayableEntryUseCase(payableRepo),
    updatePayableEntry: new UpdatePayableEntryUseCase(payableRepo),
    markPayableAsPaid: new MarkPayableAsPaidUseCase(payableRepo, invoiceGateway),
    cancelPayableEntry: new CancelPayableEntryUseCase(payableRepo),
    listPayableEntries: new ListPayableEntriesUseCase(payableRepo),
    getPayableEntry: new GetPayableEntryUseCase(payableRepo),
    deletePayableEntry: new DeletePayableEntryUseCase(payableRepo),
    getPayableSummary,
    getPayableCalendar: new GetPayableCalendarUseCase(payableRepo),
  });

  return { router, getPayableSummary, payableFinanceRead: new PayableFinanceReadUseCase(new SupabasePayableFinanceReadAdapter(createScopedQuery)) };
}
