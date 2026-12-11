# ADR-0051: Um só modelo de ligação entre movimento bancário e documento

- Estado: aceite
- Data: 2026-12-11

## Contexto

Um movimento bancário prova o pagamento de faturas e parcelas pela tabela
`bank_movement_entity_links` (vários documentos por movimento, valores parciais). As ocorrências de
recorrência (incluindo prestações de empréstimo) usam outro caminho: o campo único
`bank_movements.matched_entity_type/id` (um movimento ↔ uma ocorrência). Cada consumidor (conciliação,
reabertura, fluxo de caixa, DRE, recorrências) tem de conhecer os dois modelos, e um pagamento de
ocorrência em duas transferências, ou uma transferência que paga ocorrência e fatura, não tem
representação.

## Decisão

- Todas as associações movimento ↔ documento vivem em `bank_movement_entity_links`, com
  `entity_type = recurrence_occurrence` acrescentado a `invoice` e `payable_entry`.
- As ligações antigas por `matched_entity_*` são reconstruídas na tabela (migração aditiva + backfill);
  o campo fica só para sugestões (`sugestao`) e deixa de ser lido como prova de pagamento.
- Cobertura, reabertura e categoria na DRE calculam-se da mesma forma para qualquer tipo de documento.

## Alternativas consideradas

- **Manter os dois modelos** — sem migração, mas cada regra nova (cobertura, reabertura, DRE) tem de ser
  escrita duas vezes e já divergem.
- **Uma tabela de ligações por tipo de documento** — tipos mais estritos, mas multiplica as leituras e
  não resolve o movimento que paga documentos de tipos diferentes.

## Consequências

- Migração com backfill (20 movimentos em 2026-12-11), validada a seco antes de produção.
- `entity_id` deixa de ter chave estrangeira única; a integridade por tipo passa a ser verificada no
  domínio e por um relatório de integridade.
- Leituras que usam `matched_entity_*` (fluxo de caixa, recorrências, conciliação) mudam para a tabela.
