/**
 * Job: conferência «página atual de Faturas × novo Financeiro» (fase 0 de
 * `.scratch/faturas-v2-principal/spec.md`). SÓ LEITURA — não escreve nada na base de dados.
 *
 * Para cada organização (ou só a de `ORG_ID`), compara mês a mês o valor em dívida da página atual
 * com a regra nova do estado de pagamento (ADR-0047) e mostra como as faturas se vão ver no novo
 * ecrã. Valores agregados por mês e categoria; as listas «para corrigir» (por categorizar, datas
 * suspeitas) dizem fornecedor e número. Relatório interno: gravar fora do git (`.scratch/`).
 *
 * Uso:
 *   npm run invoices:conference:dev                         # todas as organizações
 *   ORG_ID=<uuid> npm run invoices:conference:dev           # uma organização
 *   OUT_DIR=.scratch/faturas-v2-principal/conferencia npm run invoices:conference:dev
 */
import fs from "node:fs";
import path from "node:path";
import "../config/env.js";
import { listOrganizations } from "../infra/scoped-db/organization-listing.js";
import { createScopedQuery } from "../infra/scoped-db/scoped-query.js";
import { SupabaseInvoiceAllocationRepository } from "../modules/invoices/adapters/out/supabase-invoice-allocation.repository.js";
import { SupabaseInvoiceLineRepository } from "../modules/invoices/adapters/out/supabase-invoice-line.repository.js";
import { SupabaseInvoiceRepository } from "../modules/invoices/adapters/out/supabase-invoice.repository.js";
import {
  FinancialBaseCategoryReaderAdapter,
  FinancialBaseOrganizationIdentityAdapter,
  OwnersPayablesLedgerAdapter,
} from "../modules/invoices/adapters/out/owner-lookups.adapters.js";
import { createInvoiceLookups } from "../modules/financial-base/financial-base.module.js";
import { createInvoiceBankAccess } from "../modules/bank-statements/bank-statements.module.js";
import { createPayableInvoiceSupport } from "../modules/payable-entries/payable-entries.module.js";
import { GetInvoiceConferenceUseCase } from "../modules/invoices/application/use-cases/get-invoice-conference.use-case.js";
import { conferenceMarkdown } from "../modules/invoices/domain/services/invoice-conference.service.js";

async function main(): Promise<void> {
  const only = process.env.ORG_ID?.trim();
  const outDir = process.env.OUT_DIR?.trim();
  const conference = new GetInvoiceConferenceUseCase(
    new SupabaseInvoiceRepository(createScopedQuery),
    new OwnersPayablesLedgerAdapter(createPayableInvoiceSupport(), createInvoiceBankAccess()),
    new FinancialBaseOrganizationIdentityAdapter(createInvoiceLookups()),
    new FinancialBaseCategoryReaderAdapter(createInvoiceLookups()),
    new SupabaseInvoiceLineRepository(createScopedQuery),
    new SupabaseInvoiceAllocationRepository(createScopedQuery),
  );

  const orgs = (await listOrganizations()).filter((o) => !only || o.organizationId === only);
  if (orgs.length === 0) throw new Error(only ? `Organização ${only} não encontrada.` : "Nenhuma organização.");

  for (const org of orgs) {
    const { report, categoryNames } = await conference.execute(org.organizationId);
    const md = conferenceMarkdown(org.name, report, (id) => categoryNames.get(id) ?? id);
    if (outDir) {
      const dir = path.isAbsolute(outDir) ? outDir : path.join(process.cwd(), outDir);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `conferencia-${org.organizationId}-${report.today}.md`);
      fs.writeFileSync(file, md, "utf8");
      console.log(`${org.name}: ${file}`);
    } else {
      console.log(md);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
