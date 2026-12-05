-- Registo de cada leitura de documento da fila (pedido do utilizador, 2026-12-05): quanto demorou, como
-- foi lida (QR/modelo ou IA, chamadas à IA), tipo e tamanho do ficheiro, e o resultado. Serve para ver
-- quais demoram mais, perceber o padrão e otimizar (relatório: npm run invoices:read-timings).
-- Só se acrescenta (nunca se altera). Sem conteúdo do documento.
-- Só aditiva. Rollback: docs/migrations/rollback/20261231110000_invoice_read_attempts.sql

create table if not exists public.invoice_read_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  document_id uuid not null,
  attempt integer not null,
  started_at timestamptz not null,
  duration_ms integer not null,
  outcome text not null,
  reading_source text null,
  ai_calls integer null,
  content_type text not null,
  size_bytes integer not null,
  filename text not null,
  created_at timestamptz not null default now(),
  constraint invoice_read_attempts_outcome_check check (outcome in ('ready', 'duplicate', 'not_invoice', 'retry_later', 'timeout', 'error')),
  constraint invoice_read_attempts_source_check check (reading_source is null or reading_source in ('deterministic', 'ai')),
  constraint invoice_read_attempts_duration_check check (duration_ms >= 0)
);

create index if not exists invoice_read_attempts_org_started_idx on public.invoice_read_attempts (org_id, started_at desc);

alter table public.invoice_read_attempts enable row level security;
drop policy if exists "invoice_read_attempts: org-scoped all" on public.invoice_read_attempts;
create policy "invoice_read_attempts: org-scoped all"
  on public.invoice_read_attempts
  for all
  to authenticated
  using (org_id = current_org())
  with check (org_id = current_org());

comment on table public.invoice_read_attempts is 'Uma linha por leitura de documento da fila: duração, como foi lida e resultado (para medir e otimizar).';
