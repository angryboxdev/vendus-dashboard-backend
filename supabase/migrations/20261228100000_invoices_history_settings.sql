-- Fase 2 do novo ecrã de Faturas (.scratch/faturas-v2-principal, B5 + B6). Só aditiva.
--  * invoice_audit_logs: a ação 'payment' (pagamento registado à mão, total ou parcial) passa a ser
--    aceite — o histórico da fatura mostra-o a partir de agora. Os valores antigos continuam válidos.
--  * invoice_settings: definições de faturas por empresa. Por agora só «confirmar automaticamente
--    as faturas lidas pelo QR da AT» (desligado por defeito; aplicado pela fila de leitura, fase 3).
-- Idempotente. Rollback: docs/migrations/rollback/20261228100000_invoices_history_settings.sql

alter table public.invoice_audit_logs drop constraint if exists invoice_audit_logs_action_check;
alter table public.invoice_audit_logs
  add constraint invoice_audit_logs_action_check check (action in ('create', 'confirm', 'update', 'delete', 'payment'));

create table if not exists public.invoice_settings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  auto_confirm_with_qr boolean not null default false,
  updated_by text null,
  updated_at timestamptz not null default now(),
  constraint invoice_settings_org_key unique (org_id)
);

alter table public.invoice_settings enable row level security;
drop policy if exists "invoice_settings: org-scoped all" on public.invoice_settings;
create policy "invoice_settings: org-scoped all"
  on public.invoice_settings
  for all
  to authenticated
  using (org_id = current_org())
  with check (org_id = current_org());

comment on table public.invoice_settings is 'Definições de faturas por empresa (novo Financeiro, fase 2).';
comment on column public.invoice_settings.auto_confirm_with_qr is 'Confirmar sozinhas as faturas lidas pelo QR da AT sem problemas (aplicado pela fila de leitura).';
