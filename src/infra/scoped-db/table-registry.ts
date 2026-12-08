/**
 * The table registry (D1/D10, ADR-0008). One entry per table queried
 * anywhere in the codebase, recording which column carries the organization
 * and whether the table is location-bearing.
 *
 * `TABLE_REGISTRY` is declared `as const`, so `TableName` below is the union
 * of its keys as string literals — passing a table name the registry
 * doesn't know about to `ScopedQuery.table(...)` is a compile error, not a
 * runtime failure. There is no dynamic table name anywhere in the codebase
 * (verified by grep, per spec.md D1), so this types cleanly with no escape
 * hatch.
 *
 * `organizations` is expressed here rather than exempted: its organization
 * key is its own primary key (`id`), so reading one's own organization row
 * is an ordinary scoped query.
 *
 * This list is sourced from `supabase/migrations/20260822150000_tenancy_schema_pass.sql`
 * (55 tables given an `org_id` column there) minus two that migration also
 * covers but this registry doesn't need: `app_users` (dropped outright in
 * `20260825130000_drop_app_users.sql`) and `cost_centers` (still exists, but
 * nothing in `src/` queries it — grep confirms zero `.from("cost_centers")`
 * sites) — plus `organizations`, `locations` and `org_members`, which that
 * migration doesn't touch (they got `org_id`/their own id earlier, in
 * `20260822143602_tenant_root_tables.sql` and
 * `20260825120000_org_members_and_token_hook.sql`). 55 − 2 + 3 = 56 tables,
 * not the 58 the ticket's prose cites.
 *
 * That's independently re-derived here, not a correction spec.md itself
 * makes — spec.md's own "correction to the counts in circulation" section
 * only revisits the 406→371 *call-site* count, not this table count, so
 * don't read this as spec.md backing the 56 figure. The most likely source
 * of the extra two is a naive `.from(` grep over the whole tree catching
 * `Buffer.from("img")` / `Buffer.from("pdf")` in a test fixture as if they
 * were table names — but that's a guess, not a verified cause. What *is*
 * verified: a `.from("...")` grep over `src/` with `Array.from`/`Buffer.from`
 * excluded, and every result is a literal string (no dynamic table name
 * anywhere) — every table it finds has an entry below, and every entry below
 * is queried somewhere in `src/`.
 *
 * Reused twice more, per spec.md's Notes: as the fixture list for this
 * folder's own tests, and as the table-and-key list the eventual org-claim
 * RLS policies are written from.
 */

export interface TableRegistryEntry {
  /** The column on this table that carries the organization. */
  readonly organizationColumn: string;
  /** Whether this table carries a `location_id` (D3: five tables do). */
  readonly locationBearing: boolean;
}

export const TABLE_REGISTRY = {
  // organizations is keyed on its own primary key — see module doc above.
  organizations: { organizationColumn: "id", locationBearing: false },

  locations: { organizationColumn: "org_id", locationBearing: false },
  // Módulo calendar (Base Organizacional — eventos empresariais e auditoria; os feriados são `hr_public_holidays`).
  company_events: { organizationColumn: "org_id", locationBearing: true },
  calendar_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  // Módulo documents (Base Organizacional — auditoria dos documentos da Empresa).
  document_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  // Módulo locations (Base Organizacional — Locais).
  location_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  // Módulo organization (Base Organizacional — Empresa).
  organization_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  org_members: { organizationColumn: "org_id", locationBearing: false },
  // Utilizadores & Perfis de Acesso 2.0: perfis de acesso por organização.
  access_profiles: { organizationColumn: "org_id", locationBearing: false },

  // Módulo Contabilidade — "Documento" (qualquer documento contabilístico/
  // fiscal sem fluxo bancário normal da empresa: fatura paga por sócio/
  // funcionário, comissão de plataforma, nota de crédito fora do fluxo
  // normal, documento manual, regularização, outro).
  accounting_documents: { organizationColumn: "org_id", locationBearing: false },
  accounting_document_attachments: { organizationColumn: "org_id", locationBearing: false },
  accounting_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  accounting_settings: { organizationColumn: "org_id", locationBearing: false },

  // Módulo Stock — "Compra por rever" (integração Financeiro→Stock).
  stock_purchase_reviews: { organizationColumn: "org_id", locationBearing: false },
  stock_review_lines: { organizationColumn: "org_id", locationBearing: true },
  stock_review_learned_mappings: { organizationColumn: "org_id", locationBearing: false },
  // Orçamento diário de IA por organização (20261112160000_ai_usage_daily).
  ai_usage_daily: { organizationColumn: "org_id", locationBearing: false },
  // Apresentação de compra por fornecedor/artigo (20261113100000_supplier_purchase_presentations).
  supplier_purchase_presentations: { organizationColumn: "org_id", locationBearing: false },
  // Regras de entrada no Stock por tipo de artigo (20261114100000_stock_entry_rules).
  stock_entry_rules: { organizationColumn: "org_id", locationBearing: false },
  // Localização principal do Stock por empresa (20261117100000_stock_settings_default_location).
  stock_settings: { organizationColumn: "org_id", locationBearing: false },
  // IVA das vendas para a margem dos pratos (20261129100000_menu_xs_and_sales_vat).
  menu_costing_settings: { organizationColumn: "org_id", locationBearing: false },
  // Demonstração do Stock: cenários fictícios da empresa real (20261201100000_stock_demo_organizations).
  stock_demo_organizations: { organizationColumn: "org_id", locationBearing: false },
  // Versões das fichas técnicas, gravadas por triggers (20261118100000_recipe_versions).
  recipe_versions: { organizationColumn: "org_id", locationBearing: false },
  stock_review_audit_logs: { organizationColumn: "org_id", locationBearing: false },

  // Módulo Stock — Contagem Física de Stock 2.0.
  stock_count_sessions: { organizationColumn: "org_id", locationBearing: true },
  stock_count_lines: { organizationColumn: "org_id", locationBearing: false },
  stock_count_attempts: { organizationColumn: "org_id", locationBearing: false },
  stock_count_components: { organizationColumn: "org_id", locationBearing: false },
  stock_count_zones: { organizationColumn: "org_id", locationBearing: true },
  stock_item_count_units: { organizationColumn: "org_id", locationBearing: false },
  stock_count_settings: { organizationColumn: "org_id", locationBearing: false },
  stock_count_audit_logs: { organizationColumn: "org_id", locationBearing: false },

  // Módulo Stock — Planeamento de Stock (Stock Intelligence 3.0).
  sales_demand_actuals_daily: { organizationColumn: "org_id", locationBearing: true },
  forecast_runs: { organizationColumn: "org_id", locationBearing: true },
  forecast_demand_points: { organizationColumn: "org_id", locationBearing: false },
  forecast_stock_requirements: { organizationColumn: "org_id", locationBearing: false },
  replenishment_recommendations: { organizationColumn: "org_id", locationBearing: false },
  recommendation_reviews: { organizationColumn: "org_id", locationBearing: false },
  planning_alerts: { organizationColumn: "org_id", locationBearing: true },
  forecast_feedback: { organizationColumn: "org_id", locationBearing: true },
  // financial-base — calendário de entrega de fornecedor (D10 para o módulo acima).
  supplier_delivery_schedules: { organizationColumn: "org_id", locationBearing: true },

  // org-integration-credentials spec, ticket 04: AirMenu credentials (one
  // row per org) and per-location config — see
  // supabase/migrations/20260905090000_create_airmenu_credentials_tables.sql.
  airmenu_credentials: { organizationColumn: "org_id", locationBearing: false },
  airmenu_location_config: { organizationColumn: "org_id", locationBearing: true },

  analytics_monthly_cache: { organizationColumn: "org_id", locationBearing: false },
  bank_accounts: { organizationColumn: "org_id", locationBearing: false },
  bank_movement_entity_links: { organizationColumn: "org_id", locationBearing: false },
  bank_movement_match_hints: { organizationColumn: "org_id", locationBearing: false },
  bank_movements: { organizationColumn: "org_id", locationBearing: false },
  bank_reconciliation_rules: { organizationColumn: "org_id", locationBearing: false },
  bank_statement_imports: { organizationColumn: "org_id", locationBearing: false },
  banks: { organizationColumn: "org_id", locationBearing: false },
  // D3/D4: event-grain table, location_id NOT NULL.
  cash_closings: { organizationColumn: "org_id", locationBearing: true },
  channels: { organizationColumn: "org_id", locationBearing: false },
  classification_rules: { organizationColumn: "org_id", locationBearing: false },
  cost_center_categories: { organizationColumn: "org_id", locationBearing: false },
  cost_center_groups: { organizationColumn: "org_id", locationBearing: false },
  crm_action_types: { organizationColumn: "org_id", locationBearing: false },
  crm_contacts: { organizationColumn: "org_id", locationBearing: false },
  crm_customer_actions: { organizationColumn: "org_id", locationBearing: false },
  crm_customer_tags: { organizationColumn: "org_id", locationBearing: false },
  crm_customers: { organizationColumn: "org_id", locationBearing: false },
  crm_orders: { organizationColumn: "org_id", locationBearing: false },
  crm_parameters: { organizationColumn: "org_id", locationBearing: false },
  crm_scripts: { organizationColumn: "org_id", locationBearing: false },
  crm_tags: { organizationColumn: "org_id", locationBearing: false },
  dre_custos_fixos: { organizationColumn: "org_id", locationBearing: false },
  dre_custos_variaveis: { organizationColumn: "org_id", locationBearing: false },
  dre_monthly_parameters: { organizationColumn: "org_id", locationBearing: false },
  // Extratos das plataformas de delivery: da empresa, sem loja.
  delivery_platform_statements: { organizationColumn: "org_id", locationBearing: false },
  delivery_product_mappings: { organizationColumn: "org_id", locationBearing: false },
  hr_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  hr_document_categories: { organizationColumn: "org_id", locationBearing: false },
  hr_employee_documents: { organizationColumn: "org_id", locationBearing: false },
  hr_employees: { organizationColumn: "org_id", locationBearing: false },
  // Base Organizacional — Cargos (ticket 07) e outros locais autorizados (ticket 08).
  hr_positions: { organizationColumn: "org_id", locationBearing: false },
  hr_employee_locations: { organizationColumn: "org_id", locationBearing: true },
  hr_public_holidays: { organizationColumn: "org_id", locationBearing: false },
  // D3/D4/D5: the allocation grain — location_id nullable (org-wide cost vs.
  // allocated to one store), not absent.
  invoice_lines: { organizationColumn: "org_id", locationBearing: true },
  invoices: { organizationColumn: "org_id", locationBearing: false },
  // Faturas por email (migração 20261203100000). inbound_email_events NÃO entra: é técnica, sem org_id
  // (idempotência antes de se saber a empresa) e só se lê/escreve em inbound-email-store.ts.
  invoice_inbound_addresses: { organizationColumn: "org_id", locationBearing: false },
  invoice_email_intake_settings: { organizationColumn: "org_id", locationBearing: false },
  // Fase 2 do novo Financeiro (migração 20261228100000): definições de faturas por empresa.
  invoice_settings: { organizationColumn: "org_id", locationBearing: false },
  // Fase 3 (migração 20261229100000): fila de documentos carregados.
  invoice_received_documents: { organizationColumn: "org_id", locationBearing: false },
  // Registo dos tempos de leitura da fila (migração 20261231110000).
  invoice_read_attempts: { organizationColumn: "org_id", locationBearing: false },
  // Empréstimos: condições do contrato e mudanças da TAN (migração 20261231160000).
  loans: { organizationColumn: "org_id", locationBearing: false },
  loan_rate_changes: { organizationColumn: "org_id", locationBearing: false },
  invoice_inbound_attachments: { organizationColumn: "org_id", locationBearing: false },
  // spec E ticket 01: pairing codes and location tokens, both keyed by
  // (org_id, location_id) — see supabase/migrations/20260903072439_create_location_credentials_tables.sql.
  location_tokens: { organizationColumn: "org_id", locationBearing: true },
  pairing_codes: { organizationColumn: "org_id", locationBearing: true },
  payable_entries: { organizationColumn: "org_id", locationBearing: false },
  pizza_prices: { organizationColumn: "org_id", locationBearing: false },
  pizza_recipe_items: { organizationColumn: "org_id", locationBearing: false },
  pizza_recipes: { organizationColumn: "org_id", locationBearing: false },
  pizzas: { organizationColumn: "org_id", locationBearing: false },
  preparation_items: { organizationColumn: "org_id", locationBearing: false },
  preparations: { organizationColumn: "org_id", locationBearing: false },
  recurring_contracts: { organizationColumn: "org_id", locationBearing: false },
  recurring_occurrences: { organizationColumn: "org_id", locationBearing: false },
  stock_categories: { organizationColumn: "org_id", locationBearing: false },
  stock_items: { organizationColumn: "org_id", locationBearing: false },
  // D3/D4: event-grain table, location_id NOT NULL.
  stock_movements: { organizationColumn: "org_id", locationBearing: true },
  supplier_article_mappings: { organizationColumn: "org_id", locationBearing: false },
  supplier_import_hints: { organizationColumn: "org_id", locationBearing: false },
  supplier_invoice_import_lines: { organizationColumn: "org_id", locationBearing: false },
  supplier_invoice_imports: { organizationColumn: "org_id", locationBearing: false },
  suppliers: { organizationColumn: "org_id", locationBearing: false },
  vendus_product_mapping: { organizationColumn: "org_id", locationBearing: false },
  // spec C (org-integration-credentials) ticket 03: one row per organization.
  vendus_credentials: { organizationColumn: "org_id", locationBearing: false },
  // spec C ticket 03: keyed by (org_id, location_id), like location_tokens/pairing_codes.
  vendus_location_config: { organizationColumn: "org_id", locationBearing: true },
  sales_summary_cache: { organizationColumn: "org_id", locationBearing: false },
  // Análise de Vendas: blocos dia×hora×canal e dias já guardados (cache de dias fechados).
  sales_analysis_buckets: { organizationColumn: "org_id", locationBearing: false },
  sales_analysis_days: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 1 (ticket 02): motor de configurações (C11) e Idempotency-Key persistente (ADR-0022).
  setting_profiles: { organizationColumn: "org_id", locationBearing: false },
  setting_profile_targets: { organizationColumn: "org_id", locationBearing: false },
  setting_values: { organizationColumn: "org_id", locationBearing: false },
  http_idempotency_keys: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 1 (ticket 03): auditoria transversal append-only, encadeada por hash.
  audit_events: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 1 (ticket 04): estrutura organizacional.
  org_departments: { organizationColumn: "org_id", locationBearing: false },
  org_groups: { organizationColumn: "org_id", locationBearing: false },
  employee_org_assignments: { organizationColumn: "org_id", locationBearing: false },
  org_contacts: { organizationColumn: "org_id", locationBearing: false },
  org_terms_acceptances: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 1 (ticket 05): âmbitos de utilizadores e privacidade por campo.
  access_scopes: { organizationColumn: "org_id", locationBearing: false },
  access_field_privacy: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 1 (ticket 10): notificações na aplicação.
  notifications: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 2: pessoas e contratos.
  collective_agreements: { organizationColumn: "org_id", locationBearing: false },
  employment_contracts: { organizationColumn: "org_id", locationBearing: false },
  employee_managers: { organizationColumn: "org_id", locationBearing: false },
  compensation_items: { organizationColumn: "org_id", locationBearing: false },
  employee_compensations: { organizationColumn: "org_id", locationBearing: false },
  custom_field_definitions: { organizationColumn: "org_id", locationBearing: false },
  employee_custom_values: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 3: base do tempo.
  work_schedules: { organizationColumn: "org_id", locationBearing: false },
  work_schedule_versions: { organizationColumn: "org_id", locationBearing: false },
  holiday_calendars: { organizationColumn: "org_id", locationBearing: false },
  holiday_calendar_days: { organizationColumn: "org_id", locationBearing: false },
  vacation_calendars: { organizationColumn: "org_id", locationBearing: false },
  time_assignments: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 4: assiduidade. location_id das marcações é só evidência (âmbito por colaborador).
  clock_events: { organizationColumn: "org_id", locationBearing: false },
  break_types: { organizationColumn: "org_id", locationBearing: false },
  clock_types: { organizationColumn: "org_id", locationBearing: false },
  clock_revisions: { organizationColumn: "org_id", locationBearing: false },
  clock_correction_requests: { organizationColumn: "org_id", locationBearing: false },
  attendance_days: { organizationColumn: "org_id", locationBearing: false },
  attendance_adjustments: { organizationColumn: "org_id", locationBearing: false },
  attendance_incidents: { organizationColumn: "org_id", locationBearing: false },
  attendance_recalc_queue: { organizationColumn: "org_id", locationBearing: false },
  // Assiduidade V2: decisão de conferência por dia (ADR-0043).
  attendance_day_reviews: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 5: ausências, aprovações e saldos.
  absence_types: { organizationColumn: "org_id", locationBearing: false },
  approval_flows: { organizationColumn: "org_id", locationBearing: false },
  absence_requests: { organizationColumn: "org_id", locationBearing: false },
  approval_decisions: { organizationColumn: "org_id", locationBearing: false },
  leave_balance_entries: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 6: banco de horas.
  time_bank_entries: { organizationColumn: "org_id", locationBearing: false },
  time_bank_validations: { organizationColumn: "org_id", locationBearing: false },
  hour_categories: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 7: escalas e turnos.
  roster_shift_templates: { organizationColumn: "org_id", locationBearing: false },
  rosters: { organizationColumn: "org_id", locationBearing: false },
  roster_shifts: { organizationColumn: "org_id", locationBearing: false },
  roster_publications: { organizationColumn: "org_id", locationBearing: false },
  roster_swaps: { organizationColumn: "org_id", locationBearing: false },
  // Escalas: áreas de trabalho por centro (a área de cada turno vive em roster_shifts.area_id).
  work_areas: { organizationColumn: "org_id", locationBearing: true },
  // Escalas: Plano de Cobertura (mínimos por centro/área; opcional por empresa).
  coverage_rules: { organizationColumn: "org_id", locationBearing: true },
  // Novo RH Fase 8: períodos, fechos, reaberturas e exportações.
  pay_periods: { organizationColumn: "org_id", locationBearing: false },
  pay_period_closures: { organizationColumn: "org_id", locationBearing: false },
  pay_period_reopenings: { organizationColumn: "org_id", locationBearing: false },
  export_jobs: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH Fase 9: comunicados, alertas, solicitações e tarefas.
  announcements: { organizationColumn: "org_id", locationBearing: false },
  announcement_versions: { organizationColumn: "org_id", locationBearing: false },
  announcement_recipients: { organizationColumn: "org_id", locationBearing: false },
  announcement_receipts: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH FE-065: envio de documentos a vários colaboradores.
  document_distributions: { organizationColumn: "org_id", locationBearing: false },
  document_distribution_recipients: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH FE-092: entidades legais e a entidade de cada centro.
  legal_entities: { organizationColumn: "org_id", locationBearing: false },
  legal_entity_locations: { organizationColumn: "org_id", locationBearing: false },
  // Novo RH FE-054: convites e pedidos de adesão.
  invitations: { organizationColumn: "org_id", locationBearing: false },
  join_requests: { organizationColumn: "org_id", locationBearing: false },
  dashboard_layouts: { organizationColumn: "org_id", locationBearing: false },
  location_google_places: { organizationColumn: "org_id", locationBearing: false },
  fiscal_document_identities: { organizationColumn: "org_id", locationBearing: false },
  fiscal_document_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  supplier_location_rules: { organizationColumn: "org_id", locationBearing: false },
  invoice_allocations: { organizationColumn: "org_id", locationBearing: true },
  invoice_audit_logs: { organizationColumn: "org_id", locationBearing: false },
  alert_rules: { organizationColumn: "org_id", locationBearing: false },
  alerts: { organizationColumn: "org_id", locationBearing: false },
  custom_request_forms: { organizationColumn: "org_id", locationBearing: false },
  custom_requests: { organizationColumn: "org_id", locationBearing: false },
  ops_tasks: { organizationColumn: "org_id", locationBearing: false },
  // Faturação certificada AT (módulo invoicing): escrita só pelas RPC.
  invoicing_series: { organizationColumn: "org_id", locationBearing: true },
  invoicing_documents: { organizationColumn: "org_id", locationBearing: true },
  invoicing_document_lines: { organizationColumn: "org_id", locationBearing: false },
  invoicing_document_taxes: { organizationColumn: "org_id", locationBearing: false },
  invoicing_events: { organizationColumn: "org_id", locationBearing: false },
  // F6: registo das comunicações à AT (append-only) e credenciais WFA cifradas (só o backend lê).
  invoicing_at_communications: { organizationColumn: "org_id", locationBearing: false },
  invoicing_at_credentials: { organizationColumn: "org_id", locationBearing: false },
  // POS do Mezza (fase 1): produtos da caixa, configuração e registo das vendas (append-only).
  pos_products: { organizationColumn: "org_id", locationBearing: false },
  pos_settings: { organizationColumn: "org_id", locationBearing: false },
  pos_sales: { organizationColumn: "org_id", locationBearing: false },
  pos_stock_moves: { organizationColumn: "org_id", locationBearing: false },
  pos_employee_prefs: { organizationColumn: "org_id", locationBearing: false },
} as const satisfies Record<string, TableRegistryEntry>;

export type TableName = keyof typeof TABLE_REGISTRY;
