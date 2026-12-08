-- Rollback de 20261231130000_invoice_lines_position.sql
alter table public.invoice_lines drop column if exists position;
