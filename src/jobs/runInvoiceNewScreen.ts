/**
 * Job: ligar/desligar o novo ecrã de Faturas para UMA empresa (fase 4, piloto — ver
 * `.scratch/faturas-v2-principal/spec.md`). O piloto é por empresa e decidido fora do ecrã: ninguém o
 * liga para a empresa inteira por engano. Desligar também se faz no próprio ecrã («Desligar o novo ecrã»).
 *
 * Uso (ORG_ID obrigatório; sem ENABLE só mostra o estado):
 *   ORG_ID=<uuid> npm run invoices:new-screen:dev                  # estado atual
 *   ORG_ID=<uuid> ENABLE=true npm run invoices:new-screen:dev      # ligar
 *   ORG_ID=<uuid> ENABLE=false npm run invoices:new-screen:dev     # desligar
 */
import "../config/env.js";
import { listOrganizations } from "../infra/scoped-db/organization-listing.js";
import { createScopedQuery } from "../infra/scoped-db/scoped-query.js";
import { SupabaseInvoiceSettingsRepository } from "../modules/invoices/adapters/out/supabase-invoice-settings.repository.js";
import { UpdateInvoiceSettingsUseCase } from "../modules/invoices/application/use-cases/invoice-history-settings.use-cases.js";

async function main(): Promise<void> {
  const only = process.env.ORG_ID?.trim();
  if (!only) throw new Error("Indique ORG_ID (o piloto é por empresa).");
  const enable = process.env.ENABLE?.trim();
  if (enable !== undefined && enable !== "true" && enable !== "false") throw new Error("ENABLE tem de ser true ou false.");

  const org = (await listOrganizations()).find((o) => o.organizationId === only);
  if (!org) throw new Error(`Organização ${only} não encontrada.`);
  const repo = new SupabaseInvoiceSettingsRepository(createScopedQuery);

  if (enable === undefined) {
    const s = await repo.get(org.organizationId);
    console.log(`${org.name}: novo ecrã de Faturas ${s.newScreenEnabled ? "LIGADO" : "desligado"}.`);
    return;
  }
  const s = await new UpdateInvoiceSettingsUseCase(repo).execute(org.organizationId, { newScreenEnabled: enable === "true" }, "script (piloto)");
  console.log(`${org.name}: novo ecrã de Faturas ${s.newScreenEnabled ? "LIGADO" : "desligado"}.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
