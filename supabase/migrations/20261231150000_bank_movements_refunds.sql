-- Devoluções e estornos (2026-12-07): uma ENTRADA pode ser justificada como «devolucao» (compra
-- devolvida, comissão do banco devolvida, débito direto revertido) e abate à categoria onde é posta.
-- As entradas que parecem devoluções deixam de ficar «conciliadas sem fatura» na importação: ficam
-- «devolucao_por_classificar» (por conciliar) até serem classificadas.

alter table public.bank_movements drop constraint if exists bank_movements_justification_type_check;
alter table public.bank_movements add constraint bank_movements_justification_type_check
  check (justification_type is null or justification_type = any (array[
    'fatura', 'recibo_comprovativo', 'contrato_recorrencia', 'despesa_bancaria_automatica',
    'transferencia_interna', 'emprestimo_financiamento', 'sem_justificativa', 'devolucao'
  ]::text[]));

alter table public.bank_movements drop constraint if exists bank_movements_reconciliation_status_check;
alter table public.bank_movements add constraint bank_movements_reconciliation_status_check
  check (reconciliation_status = any (array[
    'conciliado_com_fatura', 'conciliado_parcial', 'conciliado_sem_fatura', 'justificado', 'sugestao',
    'pendente_de_documento', 'saida_nao_justificada', 'transferencia_interna', 'divergente',
    'ignorado_com_motivo', 'devolucao_por_classificar'
  ]::text[]));

alter table public.bank_reconciliation_rules drop constraint if exists bank_reconciliation_rules_justification_type_check;
alter table public.bank_reconciliation_rules add constraint bank_reconciliation_rules_justification_type_check
  check (justification_type = any (array[
    'fatura', 'recibo_comprovativo', 'contrato_recorrencia', 'despesa_bancaria_automatica',
    'transferencia_interna', 'emprestimo_financiamento', 'sem_justificativa', 'devolucao'
  ]::text[]));
