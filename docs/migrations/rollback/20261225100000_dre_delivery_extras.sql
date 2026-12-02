-- Rollback de 20261225100000_dre_delivery_extras.sql: apaga a mercadoria oferecida e o «já lançado»
-- dos parâmetros do mês.

alter table public.dre_monthly_parameters
  drop constraint if exists dre_monthly_parameters_offered_check;

alter table public.dre_monthly_parameters
  drop column if exists delivery_extras_confirmed;
alter table public.dre_monthly_parameters
  drop column if exists offered_bolt_food_cents;
alter table public.dre_monthly_parameters
  drop column if exists offered_glovo_cents;
alter table public.dre_monthly_parameters
  drop column if exists offered_uber_eats_cents;
