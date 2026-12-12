/**
 * Job: repara o estado de conciliação das faturas de UMA empresa pelas ligações reais ao banco
 * (F5 do Financeiro interligado — `.scratch/financeiro-modular/spec.md`). Não mexe em pagamentos.
 *
 * Uso (ORG_ID obrigatório; sem APPLY só mostra o que mudaria):
 *   ORG_ID=<uuid> npm run bank:repair-reconciliation:dev                                   # a seco
 *   ORG_ID=<uuid> APPLY=true BACKUP_FILE=<caminho.json> npm run bank:repair-reconciliation:dev
 *   ORG_ID=<uuid> RESTORE_FILE=<caminho.json> npm run bank:repair-reconciliation:dev       # repor (rollback)
 * A cópia (BACKUP_FILE) tem só ids e estados (sem nomes nem valores) e é gravada ANTES de alterar.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import "../config/env.js";
import { listOrganizations } from "../infra/scoped-db/organization-listing.js";
import { createScopedQuery } from "../infra/scoped-db/scoped-query.js";
import { SupabaseReconciliationRepairAdapter } from "../modules/bank-statements/adapters/out/supabase-reconciliation-repair.adapter.js";
import { SupabaseInvoiceReconciliationStatusAdapter } from "../modules/invoices/adapters/out/supabase-invoice-reconciliation-status.adapter.js";
import { SetInvoiceReconciliationStatusUseCase } from "../modules/invoices/application/use-cases/set-invoice-reconciliation-status.use-case.js";
import { InvoiceBankMatchReadUseCase } from "../modules/invoices/application/use-cases/invoice-bank-match-read.use-case.js";
import { SupabaseInvoiceBankMatchReadAdapter } from "../modules/invoices/adapters/out/supabase-invoice-bank-match-read.adapter.js";
import { createPayableBankMatchRead } from "../modules/payable-entries/payable-entries.module.js";
import { RepairInvoiceReconciliationStatusUseCase, type ReconciliationStatusChange } from "../modules/bank-statements/application/use-cases/repair-invoice-reconciliation-status.use-case.js";
import type { InvoiceReconciliationStatus } from "../modules/bank-statements/domain/services/invoice-coverage.service.js";

const summary = (changes: ReconciliationStatusChange[]) => {
  const by = new Map<string, number>();
  for (const c of changes) by.set(`${c.from} → ${c.to}`, (by.get(`${c.from} → ${c.to}`) ?? 0) + 1);
  return [...by.entries()].map(([k, n]) => `  ${k}: ${n}`).join("\n") || "  (nada a mudar)";
};

async function main(): Promise<void> {
  const only = process.env.ORG_ID?.trim();
  if (!only) throw new Error("Indique ORG_ID (uma empresa de cada vez).");
  const org = (await listOrganizations()).find((o) => o.organizationId === only);
  if (!org) throw new Error(`Organização ${only} não encontrada.`);
  const adapter = new SupabaseReconciliationRepairAdapter(
    createScopedQuery,
    new SetInvoiceReconciliationStatusUseCase(new SupabaseInvoiceReconciliationStatusAdapter(createScopedQuery)),
    new InvoiceBankMatchReadUseCase(new SupabaseInvoiceBankMatchReadAdapter(createScopedQuery)),
    createPayableBankMatchRead(),
  );

  const restore = process.env.RESTORE_FILE?.trim();
  if (restore) {
    const saved = JSON.parse(readFileSync(restore, "utf8")) as { organizationId: string; changes: ReconciliationStatusChange[] };
    if (saved.organizationId !== org.organizationId) throw new Error("A cópia é de outra organização.");
    let n = 0;
    for (const c of saved.changes.filter((x) => x.applied)) {
      if (await adapter.setReconciliationStatus(org.organizationId, c.invoiceId, c.to, c.from as InvoiceReconciliationStatus)) n++;
    }
    console.log(`${org.name}: repostas ${n} de ${saved.changes.filter((x) => x.applied).length} faturas.`);
    return;
  }

  const useCase = new RepairInvoiceReconciliationStatusUseCase(adapter);
  const dry = await useCase.execute({ organizationId: org.organizationId, apply: false });
  console.log(`${org.name}: ${dry.checked} faturas lidas; a mudar ${dry.changes.length}:\n${summary(dry.changes)}`);
  if (process.env.APPLY !== "true" || dry.changes.length === 0) return;

  const backup = process.env.BACKUP_FILE?.trim();
  if (!backup) throw new Error("Com APPLY=true indique BACKUP_FILE (cópia para repor).");
  if (existsSync(backup)) throw new Error(`${backup} já existe: escolha outro ficheiro.`);
  writeFileSync(backup, JSON.stringify({ organizationId: org.organizationId, at: new Date().toISOString(), changes: dry.changes }, null, 1));
  const done = await useCase.execute({ organizationId: org.organizationId, apply: true });
  writeFileSync(backup, JSON.stringify({ organizationId: org.organizationId, at: new Date().toISOString(), changes: done.changes }, null, 1));
  console.log(`Gravadas ${done.changes.filter((c) => c.applied).length} de ${done.changes.length}. Cópia: ${backup}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
