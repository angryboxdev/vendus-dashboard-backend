-- Rollback de supabase/migrations/20261231110000_invoice_read_attempts.sql (fazer antes o rollback do código).
-- Perde-se o registo dos tempos de leitura.
drop table if exists public.invoice_read_attempts;
