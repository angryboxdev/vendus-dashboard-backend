-- Rollback de 20261231200000_bank_links_recurrence_occurrence.sql.
-- As associações continuam em bank_movements.matched_entity_* (escrita nos dois modelos), por isso
-- apagar as ligações novas não perde informação.
delete from public.bank_movement_entity_links where entity_type = 'recurrence_occurrence';
alter table public.bank_movement_entity_links drop constraint if exists bank_movement_entity_links_entity_type_check;
alter table public.bank_movement_entity_links add constraint bank_movement_entity_links_entity_type_check
  check (entity_type = any (array['invoice', 'payable_entry']::text[]));
