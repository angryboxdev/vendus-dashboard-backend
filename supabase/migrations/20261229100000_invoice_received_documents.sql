-- Fase 3 do novo ecrã de Faturas (.scratch/faturas-v2-principal, B1): fila de documentos recebidos.
-- Cada ficheiro carregado (vários de uma vez, ou fotografia) fica aqui até ser lido em segundo plano
-- pelo mesmo import das faturas. O mesmo padrão de invoice_inbound_attachments (email): estados,
-- tentativas com espera (next_attempt_at) e bloqueio por tentativa (locked_at). O ficheiro vive no
-- bucket invoice-documents (pasta inbox/) só até à leitura terminar.
-- Só aditiva. Idempotente. Rollback: docs/migrations/rollback/20261229100000_invoice_received_documents.sql

create table if not exists public.invoice_received_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  channel text not null default 'upload',
  filename text not null,
  content_type text not null,
  size_bytes integer not null,
  storage_path text null,
  status text not null default 'received',
  invoice_id uuid null,
  auto_confirmed boolean not null default false,
  error_code text null,
  error_message text null,
  attempts integer not null default 0,
  next_attempt_at timestamptz null,
  locked_at timestamptz null,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoice_received_documents_org_id_id_key unique (org_id, id),
  constraint invoice_received_documents_channel_check check (channel in ('upload', 'photo')),
  constraint invoice_received_documents_status_check check (status in ('received', 'reading', 'ready', 'duplicate', 'not_invoice', 'read_error')),
  constraint invoice_received_documents_content_type_check check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  constraint invoice_received_documents_size_check check (size_bytes > 0 and size_bytes <= 20971520),
  constraint invoice_received_documents_attempts_check check (attempts >= 0)
);

create index if not exists invoice_received_documents_org_created_idx
  on public.invoice_received_documents (org_id, created_at desc);
create index if not exists invoice_received_documents_due_idx
  on public.invoice_received_documents (status, next_attempt_at)
  where status in ('received', 'reading', 'read_error');

alter table public.invoice_received_documents enable row level security;
drop policy if exists "invoice_received_documents: org-scoped all" on public.invoice_received_documents;
create policy "invoice_received_documents: org-scoped all"
  on public.invoice_received_documents
  for all
  to authenticated
  using (org_id = current_org())
  with check (org_id = current_org());

comment on table public.invoice_received_documents is 'Fila de documentos carregados (novo Financeiro, fase 3): lidos em segundo plano pelo import das faturas.';
