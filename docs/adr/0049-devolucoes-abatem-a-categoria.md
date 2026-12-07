# Devoluções e estornos são entradas que abatem à categoria do gasto

As entradas de dinheiro eram todas aceites sozinhas na importação («conciliado sem fatura») e a DRE só
olhava para as entradas das plataformas. Uma comissão do banco devolvida, um débito direto revertido
ou um estorno contavam como dinheiro que entrou, e o gasto original ficava por inteiro na DRE.

Decidido (utilizador, 2026-12-07):

- **Novo tipo de justificação «devolucao»** (só em entradas, sempre com categoria). Na DRE a entrada
  abate à categoria em que é posta, sem IVA (o mesmo cálculo de IVA de uma saída, com o sinal
  trocado). No fluxo de caixa reduz o gasto dessa categoria e as saídas, em vez de contar como receita.
- **Só a justificação explícita abate.** Uma entrada com categoria mas outra justificação (ex.: as
  liquidações da Stripe, vendas do site) não abate nada — por isso não se usa «entrada com categoria».
- **Deteção na importação por palavras explícitas** (DEVOL, DEV, EST, ESTORNO, REVER, REEMB, ANUL): a
  entrada fica «devolucao_por_classificar» (por conciliar) em vez de aceite sozinha. «COMPRA …» a crédito
  NÃO conta: no extrato do cartão de crédito as compras vêm a crédito (medido no piloto).
- **Sugestão:** o gasto original (saída anterior, até 120 dias, com uma palavra identificadora em comum
  e valor igual ou maior; o mesmo valor primeiro) e a sua categoria; uma devolução que se repete
  (comissão devolvida todos os meses) repete a classificação do mês anterior ou vira regra.

## Consequências

- Migração: os `check` de `justification_type` (movimentos e regras) e de `reconciliation_status`.
- Transferências devolvidas e devoluções sem palavra comum ficam sem sugestão — o utilizador escolhe.
- O extrato do cartão de crédito com as compras a crédito é um problema à parte (as compras contam
  como entradas no fluxo de caixa) — por tratar.
