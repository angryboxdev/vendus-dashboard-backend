-- Fase 4 do novo ecrã de Faturas (.scratch/faturas-v2-principal): interruptor por empresa.
-- Ligado → /financial/invoices abre o novo ecrã; desligado → a página atual (que continua sempre em
-- /financial/invoices/anterior). Voltar atrás = desligar, sem deploy. Só aditiva; desligado por defeito.
-- Rollback: docs/migrations/rollback/20261230100000_invoice_settings_new_screen.sql
alter table public.invoice_settings add column if not exists new_screen_enabled boolean not null default false;
comment on column public.invoice_settings.new_screen_enabled is 'Novo ecrã de Faturas ligado para esta empresa (piloto; fase 4).';
