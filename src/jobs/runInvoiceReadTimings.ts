/**
 * Job: relatório dos tempos de leitura da fila de faturas (só leitura). Mostra, por forma de leitura
 * (QR/modelo ou IA), a mediana, até quanto demoram 90% e o máximo, os resultados e as 10 mais lentas.
 *
 * Uso:
 *   npm run invoices:read-timings:dev                       # todas as organizações, últimos 30 dias
 *   ORG_ID=<uuid> DAYS=7 npm run invoices:read-timings:dev
 */
import "../config/env.js";
import { listOrganizations } from "../infra/scoped-db/organization-listing.js";
import { createScopedQuery } from "../infra/scoped-db/scoped-query.js";
import { SupabaseReadAttemptLogAdapter } from "../modules/invoices/adapters/out/supabase-read-attempt-log.adapter.js";
import { readTimingsText, summarizeReadTimings } from "../modules/invoices/domain/services/read-timings.service.js";

async function main(): Promise<void> {
  const only = process.env.ORG_ID?.trim();
  const days = Number(process.env.DAYS ?? 30) || 30;
  const since = new Date(Date.now() - days * 86_400_000);
  const log = new SupabaseReadAttemptLogAdapter(createScopedQuery);
  const orgs = (await listOrganizations()).filter((o) => !only || o.organizationId === only);
  if (orgs.length === 0) throw new Error(only ? `Organização ${only} não encontrada.` : "Nenhuma organização.");
  for (const org of orgs) {
    const entries = await log.listSince(org.organizationId, since);
    if (entries.length === 0 && !only) continue;
    console.log(readTimingsText(org.name, days, summarizeReadTimings(entries)), "\n");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
