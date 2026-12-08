-- Número de lançamento das faturas (pedido de 2026-12-04, novo ecrã de Faturas): sequencial por empresa,
-- pela ordem em que entraram na app. É uma referência estável («a fatura n.º 1234»): uma fatura apagada
-- deixa o seu número por usar e os outros não mudam.
--  1. coluna opcional entry_number;
--  2. as faturas que já existem são numeradas pela ordem de lançamento (created_at, depois id),
--     a seguir ao maior número que a empresa já tiver (por isso pode correr-se de novo sem repetir);
--  3. as novas recebem o seguinte num trigger BEFORE INSERT, a partir de um contador por empresa que
--     só sobe (invoice_entry_counters: nunca reutiliza um número, nem o da última apagada; a linha do
--     contador bloqueia lançamentos simultâneos); índice único (org_id, entry_number).
-- A tabela invoices não tinha triggers: numerar as existentes não mexe em updated_at nem em version.
-- Só aditiva. Rollback: docs/migrations/rollback/20261231100000_invoices_entry_number.sql

alter table public.invoices add column if not exists entry_number integer null;

with base as (
  select org_id, coalesce(max(entry_number), 0) as start from public.invoices group by org_id
), ranked as (
  select i.id, b.start + row_number() over (partition by i.org_id order by i.created_at, i.id) as n
  from public.invoices i
  join base b on b.org_id = i.org_id
  where i.entry_number is null
)
update public.invoices i set entry_number = r.n from ranked r where i.id = r.id;

create unique index if not exists invoices_org_entry_number_key on public.invoices (org_id, entry_number) where entry_number is not null;

-- Contador por empresa que só sobe: nunca reutiliza um número (nem o da última fatura apagada).
create table if not exists public.invoice_entry_counters (
  org_id uuid primary key references public.organizations(id),
  last_number integer not null
);
alter table public.invoice_entry_counters enable row level security;
drop policy if exists "invoice_entry_counters: org-scoped all" on public.invoice_entry_counters;
create policy "invoice_entry_counters: org-scoped all"
  on public.invoice_entry_counters
  for all
  to authenticated
  using (org_id = current_org())
  with check (org_id = current_org());

insert into public.invoice_entry_counters (org_id, last_number)
select org_id, max(entry_number) from public.invoices where entry_number is not null group by org_id
on conflict (org_id) do update set last_number = greatest(public.invoice_entry_counters.last_number, excluded.last_number);

create or replace function public.fn_invoices_assign_entry_number()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.entry_number is null then
    -- A linha do contador fica bloqueada até ao fim da transação: dois lançamentos ao mesmo tempo
    -- nunca recebem o mesmo número.
    insert into public.invoice_entry_counters (org_id, last_number) values (new.org_id, 1)
    on conflict (org_id) do update set last_number = public.invoice_entry_counters.last_number + 1
    returning last_number into new.entry_number;
  end if;
  return new;
end
$$;

drop trigger if exists trg_invoices_assign_entry_number on public.invoices;
create trigger trg_invoices_assign_entry_number
  before insert on public.invoices
  for each row execute function public.fn_invoices_assign_entry_number();

comment on column public.invoices.entry_number is 'Número de lançamento: sequencial por empresa, pela ordem de entrada na app (estável; apagadas deixam o número por usar).';
