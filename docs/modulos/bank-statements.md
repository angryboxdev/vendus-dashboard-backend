# Módulo: bank-statements

**Área:** Financeiro · **Estado (README):** ativo · **Resumo atualizado:** 2026-12-07 · **Código:** 63 ficheiros, 31 ficheiros de teste

## Objetivo
O módulo de Conciliação Bancária permite ao gestor financeiro importar extratos bancários e verificar se cada movimento está explicado — seja por uma fatura do sistema, um comprovativo avulso, uma taxa bancária automática, uma transferência interna ou outra justificativa válida. No final, o saldo calculado pelo sistema deve bater com o saldo do extrato bancário.

## Estado atual
Implementado e em produção. Último trabalho (ramo `financeiro-v2`, 2026-12-04 → 12-07, em `main`):
- Novo desenho da conciliação no frontend (Bancos → Conta → Mês; «Confirmar» de um clique nas sugestões seguras; «Fechar mês»).
- Sugestões de conciliação mais precisas (duas rondas); um clique só sem ambiguidade.
- Possíveis pagamentos no banco para faturas com mais de 30 dias de atraso.
- Devoluções e estornos: entradas que abatem à categoria do gasto (ADR-0049; migração `20261231150000_bank_movements_refunds`).
- Extratos em PDF lidos por posição: «Extrato Combinado» Millennium, cartão de crédito Millennium (`millennium_card_pdf`) e «Consultar extrato» da CGD (`cgd_pdf`); também TXT, CSV e XLSX do Millennium (datas dos XLSX corrigidas).
- «TRANSF P/CONTA EMPR» do cartão é transferência interna.
- Em curso (`.scratch/aviso-mes-incompleto/`, fase 1 feita, sem push): `GetStatementCoveragePort` — cobertura dos extratos por conta numa janela de dias, para o aviso de mês incompleto no Fluxo de caixa e na DRE.

## Arquitetura
- Código: `src/modules/bank-statements/` (domain, application, adapters); composição: `bank-statements.module.ts`; documentação detalhada: `src/modules/bank-statements/README.md`.
- Endpoints (27, sob `/api`): `DELETE /bank-statements/:id`, `DELETE /bank-statements/movements/:movId/reconcile`, `DELETE /bank-statements/rules/:ruleId`, `GET /bank-statements`, `GET /bank-statements/:id`, `GET /bank-statements/accounts/:accountId/calendar`, `GET /bank-statements/accounts/:accountId/calendar/:year/:month`, `GET /bank-statements/accounts/:accountId/calendar/:year/:month/suggestions`, `GET /bank-statements/invoices/:invoiceId/movements`, `GET /bank-statements/invoices/open-balances`, `GET /bank-statements/invoices/payment-suggestions`, `GET /bank-statements/movements/:movId/candidates`, `GET /bank-statements/movements/:movId/grouped-suggestions`, `GET /bank-statements/occurrences/candidates`, `GET /bank-statements/rules`, … — lista completa e permissões em `docs/matriz-autorizacao.md`.

## Dependências
Importa portas/tipos de: [financial-base](financial-base.md).

## Regras de negócio
Ver «Decisões de design» no README do módulo.

## Problemas conhecidos
Ver «Pontos de atenção» no README do módulo.

## Próximos trabalhos
- Candidatos (2026-12-07, por aprovar): sugestões numa só consulta (hoje uma por movimento pendente); extratos de outros bancos (uma entrada nova em `STATEMENT_PDF_TEMPLATES`); bucket `bank-statement-documents` privado.
- Histórico: liquidação agrupada pelo documento de pagamento inteiro (`payment_group_id`, ADR-0041) — feito em 2026-10-26.
