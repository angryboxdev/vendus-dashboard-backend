-- Um só modelo de ligação movimento ↔ documento (ADR-0051, 2026-12-11): as ocorrências de recorrência
-- passam a viver também em bank_movement_entity_links, como as faturas e as contas a pagar.
-- Aditiva e idempotente: alarga o CHECK e reconstrói as ligações a partir de matched_entity_*
-- (só associações reais — estado «justificado»; as sugestões ficam no campo).

alter table public.bank_movement_entity_links drop constraint if exists bank_movement_entity_links_entity_type_check;
alter table public.bank_movement_entity_links add constraint bank_movement_entity_links_entity_type_check
  check (entity_type = any (array['invoice', 'payable_entry', 'recurrence_occurrence']::text[]));

insert into public.bank_movement_entity_links
  (org_id, movement_id, entity_type, entity_id, amount_cents, allocated_amount_cents, entity_label)
select m.org_id, m.id, 'recurrence_occurrence', m.matched_entity_id, abs(m.amount), abs(m.amount), 'Ocorrência de recorrência'
from public.bank_movements m
join public.recurring_occurrences o on o.id = m.matched_entity_id and o.org_id = m.org_id
where m.matched_entity_type = 'recurrence_occurrence'
  and m.matched_entity_id is not null
  and m.reconciliation_status = 'justificado'
on conflict (movement_id, entity_id) do nothing;
