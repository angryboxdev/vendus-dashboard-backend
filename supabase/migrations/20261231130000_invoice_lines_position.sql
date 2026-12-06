-- Ordem das linhas da fatura (2026-12-06): as linhas importadas são gravadas todas no mesmo
-- milissegundo, por isso ordenar por created_at devolvia-as baralhadas (desempate pelo id aleatório).
-- position guarda a ordem em que foram dadas (a do documento). As antigas lidas pelo leitor
-- determinístico (ex.: Makro) recuperam-na de reading_meta.order (ordem global no documento); as
-- restantes ficam a null e mantêm a ordem anterior. Só aditiva. Rollback: docs/migrations/rollback/20261231130000_invoice_lines_position.sql
alter table public.invoice_lines add column if not exists position integer;
comment on column public.invoice_lines.position is 'Ordem da linha na fatura (0, 1, 2…), a do documento. Null nas linhas anteriores a 2026-12-06.';

update public.invoice_lines
   set position = (reading_meta->>'order')::integer
 where position is null
   and reading_meta is not null
   and jsonb_typeof(reading_meta->'order') = 'number';
