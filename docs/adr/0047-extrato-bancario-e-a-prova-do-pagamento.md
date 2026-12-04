# ADR-0047: O extrato bancário é a prova do pagamento — um só estado de pagamento visível

- Estado: aceite
- Data: 2026-12-01

## Contexto

A fatura tem dois campos ortogonais — `status` (paga/por pagar) e `reconciliation_status`
(none/pending/partial/reconciled) — e o ecrã mostra ambos (ex.: separador «Aguardando
conciliação»). Conciliar já marca a fatura paga e marcar paga à mão deixa-a «à espera de
conciliação», mas o utilizador não sabe se tem de fazer uma coisa, a outra ou as duas. Além
disso, três módulos (invoices, payable-entries, bank-statements) gravam o estado «paga»
diretamente.

## Decisão

- O utilizador vê **um único Estado de pagamento**, derivado: Por pagar / Em atraso, Paga
  parcialmente, Paga · a confirmar no banco, Paga ✓, Paga fora do banco, Paga por compensação.
- **Associar o movimento bancário é pagar.** O caminho normal é importar o extrato e aceitar a sugestão.
- O pagamento manual é **Registar pagamento** com meio obrigatório: conta da empresa → a confirmar
  no banco (alerta se o extrato que cobre a data chegar sem movimento compatível); meio sem extrato
  → paga fora do banco (final).
- Anular a associação devolve o estado anterior, sem perder o pagamento registado à mão.
- Há **um único caminho** que altera o estado de pagamento de uma fatura (o domínio das faturas);
  os outros módulos pedem-no por porta, nunca gravam a tabela.

## Alternativas consideradas

- **Manter dois estados visíveis** — fiel ao modelo de dados, mas é a fonte da confusão atual.
- **Obrigar sempre a registar o pagamento e depois conciliar** — dupla tarefa sem ganho de informação.
- **Alerta por prazo fixo para «a confirmar»** — falsos alarmes quando o extrato ainda não foi importado.

## Consequências

- Os dois campos podem continuar a existir internamente; o estado visível é calculado.
- O «marcar paga» das contas a pagar e as escritas diretas da conciliação passam pela porta das faturas.

## Adenda (2026-12-04, grilling de «A pagar»)

- **Paga por compensação** — novo estado final: notas de crédito do mesmo fornecedor cobrem o total
  da fatura, não sai dinheiro e não há movimento a esperar. Sem ele, uma fatura totalmente
  compensada ficaria «por pagar» para sempre.
- O mesmo Estado de pagamento aplica-se às **ocorrências de recorrência e aos compromissos
  pontuais**: o movimento do extrato é a prova; uma ocorrência que exige fatura pode ficar paga
  antes de ela chegar, com o aviso «falta a fatura» (débitos diretos).
- «Registar pagamento» aceita **valor parcial** (nunca acima do que falta) e **lote**; as notas de
  crédito incluídas fazem pagar o líquido, numa liquidação agrupada (ADR-0041).
