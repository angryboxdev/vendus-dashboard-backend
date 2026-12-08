-- Rollback de supabase/migrations/20261230100000_invoice_settings_new_screen.sql (fazer antes o rollback do código).
alter table public.invoice_settings drop column if exists new_screen_enabled;
