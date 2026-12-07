# Módulo: sales-analysis

**Área:** Operação · **Estado (README):** active (2026-12-02) · **Código:** `src/modules/sales-analysis/`

## Objetivo
Mostrar **quando** a loja vende — por dia, hora, dia da semana e canal — e comparar o período com o ano anterior e o mês anterior, com detalhe até à hora de um dia concreto e uma previsão do fim do mês feita com IA. Página «Análise de Vendas» no grupo Operação.

## Estado atual
Em produção desde 2026-11-21 (backend #190–#193; frontend «variante A»). Busca automática diária da AirMenu do dia anterior (depois das 5h, Lisboa). Limite da AirMenu: 2 pedidos a cada 2 s. Migração `20261223143000_sales_analysis` (com rollback).

## Arquitetura
- Código: `src/modules/sales-analysis/`; documentação detalhada: `src/modules/sales-analysis/README.md`.
- Endpoints (sob `/api`): `GET /sales-analysis?from&to&source`, `POST /sales-analysis/air-menu/fetch` (202), `GET /sales-analysis/forecast?source` — permissão `sales.analysis` (o POST só exige Ver).

## Dependências
Lê vendas do Vendus e da AirMenu. É lido pelo [cash-flow](cash-flow.md): o Mapa de rentabilidade usa daqui as vendas do delivery (ADR-0048).

## Regras de negócio
- Dias fechados guardados em blocos dia × hora × canal e nunca mais pedidos; a AirMenu só a pedido (ADR-0045).
- Só a loja principal (ADR-0012); receita bruta com IVA, líquida de notas de crédito (ADR-0011).

## Problemas conhecidos
Ver «Known gaps / open debt» no README do módulo (ex.: trabalhos de preenchimento em memória interrompidos por um deploy; a AirMenu pode omitir encomendas sem erro; esses dias ficam guardados assim).

## Próximos trabalhos
Nenhum registado.
