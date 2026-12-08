-- Rollback de supabase/migrations/20261231120000_invoice_received_documents_force_ai.sql (fazer antes o rollback do código).
alter table public.invoice_received_documents drop column if exists force_ai;
