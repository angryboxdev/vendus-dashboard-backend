-- Rollback de supabase/migrations/20261227100000_invoices_manual_payment.sql
-- ATENÇÃO: perde os pagamentos parciais registados à mão e o meio escolhido (as faturas pagas continuam pagas).
alter table public.invoices
  drop constraint if exists invoices_payment_channel_check,
  drop constraint if exists invoices_manual_paid_cents_positive,
  drop column if exists payment_channel,
  drop column if exists manual_paid_cents;
