-- Rollback de 20261231140000_invoices_lines_pending.sql
drop index if exists public.invoices_lines_pending_idx;
alter table public.invoices drop column if exists lines_pending;
