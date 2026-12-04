-- Fase 1 do novo ecrã de Faturas (.scratch/faturas-v2-principal, ADR-0047): pagamento à mão
-- parcial e com meio. Só aditiva: duas colunas opcionais, nada é reescrito. As faturas antigas
-- ficam com NULL e o estado de pagamento continua a ser derivado pela regra (meio inferido do
-- texto livre `payment_method`, data de corte 2026-12-01).

alter table public.invoices
  add column if not exists manual_paid_cents bigint null,
  add column if not exists payment_channel text null;

alter table public.invoices
  drop constraint if exists invoices_manual_paid_cents_positive,
  add constraint invoices_manual_paid_cents_positive check (manual_paid_cents is null or manual_paid_cents > 0),
  drop constraint if exists invoices_payment_channel_check,
  add constraint invoices_payment_channel_check check (payment_channel is null or payment_channel in ('company_account', 'off_bank'));

comment on column public.invoices.manual_paid_cents is 'Soma dos pagamentos parciais registados à mão (cêntimos). NULL = nenhum. ADR-0047.';
comment on column public.invoices.payment_channel is 'Meio do pagamento à mão: company_account (espera pelo extrato) ou off_bank (final). NULL = inferido de payment_method. ADR-0047.';
