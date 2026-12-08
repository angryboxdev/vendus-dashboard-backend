# ADR-0046: Núcleo financeiro genérico + pacotes por ramo (substitui parcialmente a ADR-0001)

- Estado: aceite
- Data: 2026-12-01

## Contexto

A ADR-0001 fixou o produto como vertical de restauração, com as integrações como único eixo
de variação. O objetivo passou a ser comercializar o financeiro a PMEs de outros ramos. Partes
do financeiro atual são próprias da restauração: plataformas de delivery, conferência de vendas
(Vendus/AirMenu), custo da comida, grupo «Fora da operação» na DRE e o catálogo de categorias
de base.

## Decisão

O financeiro divide-se em **núcleo genérico** (faturas, fornecedores, a pagar, recorrências,
conciliação bancária, fluxo de caixa/DRE) e **pacotes por ramo**. Cada ramo traz um **modelo de
categorias** (ponto de partida que o cliente ajusta) e, se precisar, funcionalidades próprias.
O pacote de restauração agrupa plataformas, conferência de vendas e custo da comida, e liga-se
por empresa. Por agora só existe o pacote de restauração.

O núcleo nunca depende de conceitos de restauração; o pacote depende do núcleo, nunca o contrário.

## Alternativas consideradas

- **Manter a ADR-0001 e só "não fechar portas"** — mais barato hoje, mas o acoplamento à
  restauração continuaria a crescer em cada página nova e a separação ficaria mais cara.
- **Tudo configurável desde já** (sem pacotes) — generalização prematura sem um segundo ramo real.

## Consequências

- A ADR-0001 deixa de valer para o financeiro; o resto do produto mantém-se vertical até decisão em contrário.
- As páginas do núcleo não podem mencionar restaurantes; textos e categorias vêm do modelo do ramo.
- As regras por palavra-chave com códigos fixos do catálogo atual (`EST.02`…) passam a pertencer
  ao modelo de restauração, não ao núcleo.
