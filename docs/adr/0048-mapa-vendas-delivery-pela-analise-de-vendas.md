# O Mapa lê as vendas do delivery da Análise de Vendas; ads e mercadoria oferecida lançam-se à mão

O Mapa de rentabilidade (DRE, módulo `cash-flow`) reconstituía as vendas das plataformas sem extrato
pelo SAF-T do AirMenu (importado à mão) ou pelo que as plataformas liquidavam no banco — no fim do mês
faltam as liquidações que só chegam no mês seguinte. A Análise de Vendas (`sales-analysis`, ADR-0045)
já guarda, dia a dia, o faturado da AirMenu por plataforma (Uber Eats, Glovo, Bolt Food).

Decidido (utilizador, 2026-12-02):

- **Fonte das vendas do delivery no Mapa:** os dias fechados **já guardados** na Análise de Vendas
  (porta `GetStoredMonthTotalsPort`, só lê a cache). O Mapa nunca chama a AirMenu: só muda quando a
  Análise de Vendas é atualizada (busca do mês ou busca diária das 5h). O Mapa mostra quantos dias do
  mês estão guardados e liga à Análise de Vendas para buscar os que faltam.
- **Prioridade por plataforma:** extrato importado (Uber/Glovo/Bolt) → Análise de Vendas (se o mês
  tiver algum dia guardado) → SAF-T → banco. O extrato continua a mandar porque traz comissões,
  promoções e marketing reais.
- **Comissão** sem extrato: taxa dos parâmetros do mês sobre o faturado.
- **O que a AirMenu não dá lança-se à mão no fim do mês**, por plataforma (sem extrato), num ecrã
  próprio aberto a partir das vendas do delivery no Mapa: **ads** (marketing, sem IVA — custo da
  plataforma) e **mercadoria oferecida** nas promoções (ex.: pizza doce grátis na compra de uma salgada).
  Um mês fechado com delivery e nada lançado aparece «por lançar».
- **Mercadoria oferecida a preço de venda, sem mexer no resultado.** O faturado da AirMenu é o que os
  clientes pagaram (já sem o oferecido) e os ingredientes já estão nas compras (CMV). Contar o custo
  outra vez duplicaria. Por isso o valor lançado soma-se à venda (preço de tabela, como nos extratos) e
  sai logo como «Promoções» — o Mapa mostra quanto se deu e a margem por plataforma sobre o preço de
  tabela, e o lucro fica igual.

## Consequências

- Com dias em falta na Análise de Vendas, o mês conta só o guardado (o Mapa avisa).
- O líquido sem IVA da AirMenu é aproximado (proporção líquido/bruto do período buscado, ADR-0045).
- A «faturação» do Controle geral usa o faturado com IVA (a oferecida não entra, porque não foi faturada).
- Os valores lançados à mão vivem em `dre_monthly_parameters` (migração `20261225100000`), não se
  herdam de um mês para o outro; o ecrã de parâmetros mantém-nos ao gravar as taxas.
