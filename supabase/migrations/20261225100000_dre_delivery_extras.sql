-- Mapa de rentabilidade: vendas das plataformas pela Análise de Vendas; o que a AirMenu não dá é
-- lançado à mão no fim do mês, por plataforma, nos parâmetros do mês:
--  - mercadoria oferecida nas promoções (ex.: pizza doce grátis na compra de uma salgada), a preço de
--    venda sem IVA (o marketing/ads já tem colunas próprias);
--  - «já lançado»: ads e oferecidas do mês confirmados (mesmo que a zero).
-- Idempotente.
-- Rollback: docs/migrations/rollback/20261225100000_dre_delivery_extras.sql

alter table public.dre_monthly_parameters
  add column if not exists offered_uber_eats_cents bigint not null default 0;
alter table public.dre_monthly_parameters
  add column if not exists offered_glovo_cents bigint not null default 0;
alter table public.dre_monthly_parameters
  add column if not exists offered_bolt_food_cents bigint not null default 0;
alter table public.dre_monthly_parameters
  add column if not exists delivery_extras_confirmed boolean not null default false;

alter table public.dre_monthly_parameters
  drop constraint if exists dre_monthly_parameters_offered_check;
alter table public.dre_monthly_parameters
  add constraint dre_monthly_parameters_offered_check
  check (offered_uber_eats_cents >= 0 and offered_glovo_cents >= 0 and offered_bolt_food_cents >= 0);
