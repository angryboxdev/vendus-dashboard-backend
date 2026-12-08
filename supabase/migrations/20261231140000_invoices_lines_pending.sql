-- «Linhas por ler» (2026-12-06): a fatura entrou só pelo QR da AT (já está em «Por rever»), mas as linhas
-- fazem falta pelo histórico do fornecedor (misto, poucas faturas, vai ao Stock). A fila lê-as depois,
-- em segundo plano. Só aditiva. Rollback: docs/migrations/rollback/20261231140000_invoices_lines_pending.sql
alter table public.invoices add column if not exists lines_pending boolean not null default false;
comment on column public.invoices.lines_pending is 'Linhas por ler em segundo plano (fatura lida só pelo QR cujas linhas fazem falta).';
create index if not exists invoices_lines_pending_idx on public.invoices (org_id, created_at) where lines_pending;
