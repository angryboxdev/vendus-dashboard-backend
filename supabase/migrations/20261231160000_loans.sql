-- Empréstimos (.scratch/emprestimos/spec.md, F2): condições do contrato e mudanças da TAN. O plano de
-- prestações calcula-se na leitura (módulo loans); o extrato bancário manda nos valores reais.
-- Idempotente.
-- Rollback: docs/migrations/rollback/20261231160000_loans.sql

create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  name text not null,
  bank_name text not null,
  product text,
  reference text,
  bank_account_id uuid not null,
  debit_description text not null,
  principal_cents bigint not null check (principal_cents > 0),
  rate_kind text not null check (rate_kind in ('fixed', 'variable')),
  fixed_spread_pct numeric(7,4),
  index_name text,
  index_pct numeric(7,4),
  tan_pct numeric(7,4) not null check (tan_pct >= 0),
  grace_months integer not null default 0 check (grace_months >= 0),
  amortization_months integer not null check (amortization_months > 0),
  modality text not null check (modality in ('equal_capital', 'annuity')),
  contract_date date not null,
  first_due_date date not null,
  due_day integer not null check (due_day between 1 and 31),
  opening_fee_pct numeric(7,4) not null default 0,
  opening_fee_min_cents bigint not null default 0,
  monitoring_fee_pct numeric(7,4) not null default 0,
  monitoring_fee_min_cents bigint not null default 0,
  processing_fee_cents bigint not null default 0,
  stamp_credit_pct numeric(7,4) not null default 0,
  stamp_fees_pct numeric(7,4) not null default 0,
  recurrence_id uuid,
  rule_id uuid,
  disbursement_movement_id uuid,
  contract_path text,
  capital_group_id uuid not null,
  capital_category_id uuid not null,
  costs_group_id uuid not null,
  costs_category_id uuid not null,
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists loans_org_idx on public.loans (org_id, status);
create index if not exists loans_recurrence_idx on public.loans (org_id, recurrence_id);
alter table public.loans enable row level security;
drop policy if exists "loans: org-scoped all" on public.loans;
create policy "loans: org-scoped all"
  on public.loans for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());

create table if not exists public.loan_rate_changes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  loan_id uuid not null references public.loans(id) on delete cascade,
  effective_from date not null,
  tan_pct numeric(7,4) not null check (tan_pct >= 0),
  created_at timestamptz not null default now(),
  constraint loan_rate_changes_key unique (org_id, loan_id, effective_from)
);
create index if not exists loan_rate_changes_loan_idx on public.loan_rate_changes (org_id, loan_id);
alter table public.loan_rate_changes enable row level security;
drop policy if exists "loan_rate_changes: org-scoped all" on public.loan_rate_changes;
create policy "loan_rate_changes: org-scoped all"
  on public.loan_rate_changes for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());
