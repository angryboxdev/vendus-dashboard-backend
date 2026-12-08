-- Rollback de supabase/migrations/20261231100000_invoices_entry_number.sql (fazer antes o rollback do código).
-- Perde-se a numeração de lançamento (as faturas ficam).
drop trigger if exists trg_invoices_assign_entry_number on public.invoices;
drop function if exists public.fn_invoices_assign_entry_number();
drop table if exists public.invoice_entry_counters;
drop index if exists public.invoices_org_entry_number_key;
alter table public.invoices drop column if exists entry_number;
