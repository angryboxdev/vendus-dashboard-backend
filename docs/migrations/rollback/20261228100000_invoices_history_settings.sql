-- Rollback de supabase/migrations/20261228100000_invoices_history_settings.sql
-- Fazer antes o rollback do código (a API lê/escreve estas estruturas).
-- ATENÇÃO: perde as definições de faturas e os registos de auditoria de pagamentos ('payment').
drop table if exists public.invoice_settings;
delete from public.invoice_audit_logs where action = 'payment';
alter table public.invoice_audit_logs drop constraint if exists invoice_audit_logs_action_check;
alter table public.invoice_audit_logs
  add constraint invoice_audit_logs_action_check check (action in ('create', 'confirm', 'update', 'delete'));
