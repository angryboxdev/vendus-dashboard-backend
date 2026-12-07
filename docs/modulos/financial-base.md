# Módulo: financial-base

**Área:** Financeiro · **Estado (README):** ativo (2026-09-29) · **Código:** 68 ficheiros, 27 ficheiros de teste

## Objetivo
A Angrybox tem custos que vêm de muitos sítios diferentes — fornecedores de ingredientes, serviços de limpeza, rendas, plataformas de marketing, software. Sem uma estrutura que organize esses custos, é impossível responder a perguntas simples como "quanto gastámos em operações este mês?" ou "este custo entra na DRE ou é CAPEX?".

## Estado atual
Implementado e em produção (fornecedores, grupos/subcategorias de CC, canais, identidade da organização, calendário de entregas; F2 — ficha do fornecedor, exceções por loja — em `main`).
- 2026-12-04 (#200): **um NIF = um fornecedor por organização** — NIF normalizado como `normalizeSupplierNif`, duplicados juntos no mais antigo (referências transferidas), índice único parcial `(org_id, nif)`; sem órfãos na confirmação de faturas. Migração `20261226100000_suppliers_nif_unique` (**sem rollback** em `docs/migrations/rollback/`).
- Frontend: Fornecedores passou a entrada própria no menu (2026-12-06).

## Arquitetura
- Código: `src/modules/financial-base/` (domain, application, adapters); composição: `financial-base.module.ts`; documentação detalhada: `src/modules/financial-base/README.md`.
- Endpoints (26, sob `/api`): `DELETE /financial-base/suppliers/:id/location-rules/:locationId`, `GET /financial-base/channels`, `GET /financial-base/cost-center-categories`, `GET /financial-base/cost-center-categories/:id`, `GET /financial-base/cost-center-groups`, `GET /financial-base/cost-center-groups/:id`, `GET /financial-base/cost-center-groups/financial-types`, `GET /financial-base/suppliers`, `GET /financial-base/suppliers/:id`, `GET /financial-base/suppliers/:id/delivery-schedule`, `GET /financial-base/suppliers/:id/detail`, `GET /financial-base/suppliers/:id/location-rules`, `GET /financial-base/suppliers/:id/statement-pdf`, `GET /financial-base/suppliers/kpis`, … — lista completa e permissões em `docs/matriz-autorizacao.md`.

## Dependências
Sem dependências diretas de outros módulos (integrações via portas no composition root / `src/server.ts`).

## Regras de negócio
- Rótulos da política: inherit=«Seguir a subcategoria», usually_creates_review=«Enviar por defeito», usually_skips_review=«Não enviar», decide_per_document=«Decidir no documento».

## Problemas conhecidos
Ver «Pontos de atenção» no README do módulo.

## Próximos trabalhos
- Escrever o rollback de `20261226100000` (só retira o índice; a junção não é reversível).
- 38 fornecedores com NIF incompleto (29 Financeiro, 9 Stock) sem proteção contra duplicados — candidato: ecrã «Fornecedores por corrigir».
