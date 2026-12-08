-- Área «Vendas» retirada (decisão do utilizador, 2026-12-01; código removido em
-- backend #194 e frontend #170, 2026-12-08). A 2026-12-08 o utilizador decidiu
-- apagar também as tabelas, sem cópia prévia («pode apagar e não precisa de cópias»):
-- só tinham documentos de formação e dados de teste do POS.
--
-- Apaga as tabelas, funções e a permissão criadas por:
--   20261220100000_invoicing_certified_documents, 20261220110000_invoicing_access,
--   20261220120000_invoicing_at_communication, 20261221100000_pos_phase1,
--   20261221110000_pos_phase2.
-- Os gatilhos e as políticas saem com as tabelas. As chaves estrangeiras ligam só
-- estas tabelas entre si (e daqui para organizations/legal_entities, que ficam);
-- nenhuma tabela, vista ou função que fica depende delas. Sem `cascade`: se aparecer
-- uma dependência inesperada, a migração falha em vez de apagar mais do que devia.
-- Idempotente (`if exists`).

drop table if exists
  public.pos_stock_moves,
  public.pos_employee_prefs,
  public.pos_sales,
  public.pos_settings,
  public.pos_products,
  public.invoicing_at_communications,
  public.invoicing_at_credentials,
  public.invoicing_events,
  public.invoicing_document_taxes,
  public.invoicing_document_lines,
  public.invoicing_documents,
  public.invoicing_series;

drop function if exists public.fn_invoicing_at_queue(uuid, text, integer);
drop function if exists public.fn_invoicing_cancel_document(uuid, uuid, text, text);
drop function if exists public.fn_invoicing_issue_document(uuid, uuid, integer, text, jsonb, jsonb, jsonb, text);
drop function if exists public.pos_sales_stock();
drop function if exists public.pos_products_guard_stock();
drop function if exists public.pos_stock_apply();
drop function if exists public.invoicing_series_guard();
drop function if exists public.invoicing_documents_guard();
drop function if exists public.invoicing_forbid_changes();
drop function if exists public.invoicing_insert_only_via_rpc();
drop function if exists public.invoicing_in_rpc();

-- A permissão `sales.invoicing` saiu do catálogo; tira-se dos perfis e das exceções.
update public.access_profiles
   set permissions = permissions - 'sales.invoicing', version = version + 1, updated_at = now()
 where permissions ? 'sales.invoicing';
update public.org_members
   set permission_overrides = permission_overrides - 'sales.invoicing'
 where permission_overrides ? 'sales.invoicing';
