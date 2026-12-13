# Módulo: invoices

**Área:** Financeiro · **Estado (README):** ativo · **Resumo atualizado:** 2026-12-07 · **Código:** 90 ficheiros, 32 ficheiros de teste

## Objetivo
Todos os meses chegam dezenas de faturas à Angrybox — da Makro, da EDP, da NOS, de plataformas de marketing, de fornecedores de embalagens. Sem um sistema, essas faturas ficam em papel, em email ou numa pasta de computador, e o manager não sabe ao certo o que deve, quando vence, nem quanto gastou por área.

## Estado atual
Implementado e em produção (F1–F3 da task v1.2; **redesenho `financeiro-v2`**, backend #201–#225, 2026-12-04 a 2026-12-07). Os marcadores `[ramo financeiro]` abaixo são históricos: esse trabalho já está em `main`.

**Redesenho `financeiro-v2` (2026-12-04 → 12-07, em produção):**
- Estado de pagamento derivado (ADR-0047: o extrato bancário é a prova do pagamento) e pagamento à mão parcial com meio.
- Novo ecrã de Faturas por **piloto por empresa** (fases 1–4): origem e leitura, histórico com data de corte, Configurações › Faturas, fila de documentos recebidos (vários ficheiros, fotografia, novas tentativas; 3 leituras em paralelo, limite por leitura, cadeado com validade). Ligar/desligar: `npm run invoices:new-screen` (por `ORG_ID`).
- «O QR da AT manda»: com QR lê-se sem IA; sem QR recusa, com «É fatura — ler com IA». «Ler linhas» tenta primeiro o modelo do fornecedor (Makro e outros); linhas lidas em segundo plano pelo histórico do fornecedor, pela ordem do documento; categorias sugeridas às linhas sem categoria (no conflito prevalece a classificação mais recente).
- **Fotografias (ramo `leitura-qr`, 2026-12-13, por publicar):** o QR da AT é lido na própria fotografia (`zxing-wasm`, sem rede) antes da IA; sem QR → IA com aviso. Falha da IA nunca grava rascunho vazio (motivo exato). Ficheiros verificados pelo conteúdo, não pela extensão. No ecrã: câmara ou «Escolher fotografia» (galeria), com verificação do QR antes de enviar.
- Número de lançamento sequencial por empresa (contador que nunca reutiliza números).
- Desempenho: leitura de 2,4 s para 0,5 s (processo de PDF «quente»); relatório `npm run invoices:read-timings`.
- Aviso de possível fatura duplicada (mesmo fornecedor, data e total; #188, 2026-11-16).
- Migrações: `20261227100000`→`20261231140000` (todas com rollback).

**Funcionalidades anteriores:**
- Importação por IA (PDF/imagem) com revisão; reimportação do mesmo ficheiro (SHA-256) ou da mesma identidade fiscal devolve o documento existente (F1).
- Motor único de valores no servidor ao criar/confirmar: decimal exato, descontos %/€ por linha e global, rodapé sem duplicar, IVA por taxa, «Diferença para a fatura»; finaliza só a 0,00 € (422 `amounts_not_reconciled`); ajuste de arredondamento ≤ 1 cêntimo/taxa com motivo (F1).
- Identidade fiscal partilhada com o Stock via `fiscal-documents` (409 com `code`); uma obrigação ativa por fatura; conta a pagar acompanha total/vencimento (409 `payable_settled` se já paga) (F1).
- Versão com bloqueio otimista (409 `version_conflict`), auditoria (`invoice_audit_logs`) e `Idempotency-Key` opcional em criar/importar/confirmar (F1).
- «Enviar para Stock», modos «Única | Por artigo | Por valores» + `invoice_allocations`, «Guardar rascunho», `GET /invoices/payables-summary` (F2).
- Leitor inteligente (QR fiscal, layout Makro, faturas de eletricidade linha a linha), lote em segundo plano, orçamento diário de IA, obrigações AT/SS, importar no Stock (F3c) — ver README do módulo.

## Arquitetura
- Código: `src/modules/invoices/` (domain, application, adapters); composição: `invoices.module.ts`; documentação detalhada: `src/modules/invoices/README.md`.
- Endpoints (25, sob `/api`): `DELETE /invoices/:id`, `DELETE /invoices/:invoiceId/lines/:lineId`, `GET /invoices`, `GET /invoices/:id`, `GET /invoices/alerts`, `GET /invoices/allocations`, `GET /invoices/integrity/payable-duplicates`, `GET /invoices/lines`, `GET /invoices/payables-summary`, `GET /invoices/suggest-classification/:supplierId`, `PATCH /invoices/:id`, `PATCH /invoices/:id/line-detail-mode`, `PATCH /invoices/:id/paid`, `PATCH /invoices/:id/status`, … — lista completa e permissões em `docs/matriz-autorizacao.md`.

## Dependências
Importa portas/tipos de: [financial-base](financial-base.md), [fiscal-documents](fiscal-documents.md), [stock-purchase-review](stock-purchase-review.md).

## Regras de negócio
- O servidor nunca confia nos totais enviados pelo cliente; recalcula com o motor (`domain/services/invoice-amounts.service.ts`, `src/kernel/money`).
- Notas de crédito: totais guardados negativos (entidade normaliza o sinal); cálculo em valor absoluto.
- Feed de análise `GET /invoices/lines` só inclui linhas de faturas «Por artigo» (evita dupla contagem); «Por valores» tem feed próprio `GET /invoices/allocations`.
- «Por valores»: soma das repartições = base líquida ao cêntimo; mudar a base exige rever a repartição (nunca redistribuir em silêncio).
- Trocar de modo nunca apaga linhas (antes da F2, voltar a «Única» apagava).

## Problemas conhecidos
- Relatório de IVA (accounting) só conta IVA de compras a partir de linhas «Por artigo» — faturas «Única» não entram (lacuna anterior, não corrigida).
- Edição de fatura já lançada (`PATCH /invoices/:id`) não passa pelo motor de valores.
- Sem versão em marcar como paga / mudar estado / operações de linha.
- Frontend ainda não envia `Idempotency-Key`.

## Próximos trabalhos
- Candidatos (2026-12-07, por aprovar): edição atómica «Por valores» (`allocations` no `PATCH /invoices/:id`) e `Idempotency-Key` no frontend; bucket `invoice-documents` privado com URLs assinados; paginação de `GET /invoices/lines`; remover `cost_center_id` legado.
- README do módulo com notas desatualizadas (ex.: importação por email já existe em `invoice-email-intake`).

Guia de migração F1: `docs/migrations/financeiro-f1.md`. Task completa: `.scratch/financeiro-stock-v1-2/task-mestre-v1.2.md`.
