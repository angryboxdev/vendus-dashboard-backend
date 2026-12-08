# Empréstimos

Status: intent
Data: 2026-12-07

## Problema

O banco cobra a prestação de um empréstimo num só débito. Esse débito junta amortização de capital, juros, comissões e imposto do selo.

Hoje a aplicação classifica o débito inteiro numa só categoria, ou deixa-o fora da DRE. O fluxo de caixa já tem isto registado como limitação: «uma prestação única (capital + juros num só movimento) fica toda de fora até ser repartida». Daqui resultam três problemas:

- **DRE errada:** ou fica inflacionada pelo capital, que não é custo, ou fica sem os juros, que são custo financeiro.
- **Dívida desconhecida:** não se sabe quanto falta pagar.
- **Encargos de contratação esquecidos:** os encargos cobrados na contratação ficam fora da DRE. No caso piloto são 728 € de comissão e imposto do selo, descontados no crédito do desembolso.

Hoje o trabalho é manual: criar a recorrência, criar a regra na conta e atualizar o valor quando começa a amortização. Mesmo assim, nada separa capital de juros.

## Quem usa

Quem tem acesso ao Financeiro, com as mesmas permissões das recorrências e dos bancos. Não há perfil novo.

## Resultado esperado

- **Repartição sem trabalho manual:** cada prestação conciliada aparece repartida na DRE e no fluxo de caixa.
  - O capital fica fora da DRE.
  - Juros, comissões e imposto do selo contam como custo financeiro.
- **Previsões certas:** «A pagar» e o fluxo de caixa mostram o valor certo de cada prestação futura, a partir do plano e não de uma estimativa fixa.
- **Visibilidade do empréstimo:** a gerência vê a dívida em falta, a próxima prestação e o custo do financiamento no ano.
- **Validação:** o plano calculado bate ao cêntimo com os débitos reais, ou mostra a diferença.

## Âmbito da V1

- **Página «Empréstimos» no Financeiro:**
  - lista de empréstimos;
  - por empréstimo: dívida em falta, próxima prestação (data e valor), juros e encargos pagos no ano;
  - o plano mês a mês.
- **Criar um empréstimo a partir do contrato:**
  - a IA lê só o texto das Condições Particulares, sem o bloco das partes, e pré-preenche os campos;
  - o utilizador confirma ou corrige;
  - se a leitura falhar, preenche à mão.
- **Campos:**
  - montante;
  - taxa (fixa ou componente fixa + Euribor), TAN na contratação;
  - carência, prazo de amortização e prazo global;
  - modalidade de reembolso (prestações de capital iguais + juros, ou prestação constante);
  - periodicidade;
  - comissões (contratação, acompanhamento, processamento por prestação) e imposto do selo;
  - data de contratação, dia de vencimento, conta à ordem.
- **Plano de reembolso calculado de forma determinística** pela aplicação.
- **Validação contra o extrato:** ao criar o empréstimo, compara-se o plano com os débitos já importados da conta. Mostra «bate ao cêntimo» ou a diferença por mês, sem bloquear.
- **Ligação a recorrências:**
  - cria a recorrência «Prestação» com o valor do plano em cada ocorrência mensal, e o «movimento recorrente» na conta;
  - se já existirem (caso piloto), adota-os em vez de duplicar.
- **Repartição automática de cada débito** pelo plano:
  - capital → «Fora da DRE › Empréstimos / Financ.»;
  - juros, comissões e imposto do selo → categoria nova «Juros e encargos de financiamento» (tipo financeiro, grupo Administrativo & Financeiro);
  - quando o débito se afasta do previsto além de uma pequena margem, avisa.
- **Taxa variável:** os juros reais de cada mês saem do débito (débito − capital − comissões − imposto do selo), e a taxa deduzida projeta os meses seguintes. Também pode ser corrigida à mão.
- **Desembolso:** o crédito liga-se ao empréstimo. O montante contratado fica como dívida (fora da DRE) e os encargos iniciais como custo financeiro do mês da contratação.
- **Contrato guardado** em armazenamento privado com acesso restrito.
- **Edição dos campos:** o plano recalcula-se dessa data em diante; os meses passados e conciliados ficam intocados.

## Fora de âmbito (para depois)

- Leasing, ALD, renting e outros créditos com regras próprias (IVA na renda, valor residual).
- Reembolso antecipado (total ou parcial, com comissão própria) e renegociação.
- Alertas de covenants (autonomia financeira, dívida líquida/EBITDA): exigem dados de balanço que a aplicação não tem.
- Importar o plano de amortização do banco como alternativa ao cálculo.
- Créditos em que a empresa é credora (empréstimos concedidos, suprimentos a receber).

## Fluxo principal

1. Em Financeiro › Empréstimos, o utilizador escolhe «Novo empréstimo» e carrega o contrato (PDF).
2. A aplicação retira o bloco das partes e envia à IA só o texto das Condições Particulares. Os campos chegam pré-preenchidos, com indicação dos que não foram encontrados.
3. O utilizador revê os campos e escolhe a conta à ordem, que normalmente vem do próprio contrato.
4. A aplicação calcula o plano e compara-o com os débitos que já existem nessa conta. Mostra, mês a mês, «bate ao cêntimo» ou a diferença.
5. Ao gravar:
   - cria ou adota a recorrência e o «movimento recorrente»;
   - liga o crédito do desembolso;
   - reparte as prestações já conciliadas e as seguintes.
6. Todos os meses, quando o extrato é importado, o débito é conciliado com a ocorrência e repartido sozinho. Se não bater com o previsto, aparece um aviso para rever.
7. Na página do empréstimo vê-se a dívida em falta, a próxima prestação, os encargos do ano e o plano.

## Dados envolvidos

- **Contrato:**
  - **fica guardado:** o PDF, em armazenamento privado com acesso restrito ao Financeiro. Tem dados pessoais (nomes, NIF e moradas de avalistas).
  - **vai para a IA:** só o texto das Condições Particulares, sem as partes (minimização, RGPD).
- **Campos do empréstimo e plano calculado:** valores e datas, sem dados pessoais.
- **Repartição de cada prestação:** capital, juros, comissões, imposto do selo e categoria de cada parte.
- **Dados lidos (já existem):** movimentos bancários da conta e recorrências/ocorrências.

## Módulos afetados

- **Novo módulo de empréstimos:** contrato, campos, plano, repartição.
- **payable-recurrences:** recorrência «Prestação» com valor por ocorrência; adoção da existente.
- **bank-statements:** «movimento recorrente» na conta, conciliação do débito com a ocorrência, ligação do desembolso.
- **cash-flow:** a repartição de cada prestação entra na DRE e no fluxo de caixa. Hoje a repartição vem dos documentos ligados ao movimento; aqui virá da ocorrência do plano.
- **financial-base:** categoria nova «Juros e encargos de financiamento».
- **Frontend:** página Financeiro › Empréstimos.

## Decisões tomadas

1. **Quem usa:** só quem tem acesso ao Financeiro, para ficar junto das recorrências e conciliações sem perfil novo.
2. **V1 com leitura do contrato a pré-preencher um formulário.** O formulário é o núcleo; se a leitura falhar, preenche-se à mão.
3. **Para a IA vai só o texto das Condições Particulares, sem as partes.** Os campos financeiros estão aí e não precisam de dados pessoais. Regras por banco não aguentavam a variedade de contratos.
4. **Repartição automática pelo plano, com aviso quando o débito se afasta do previsto.** O capital e as comissões são conhecidos à partida.
5. **Taxa variável deduzida do débito real.** O extrato é a prova (ADR-0047): os juros do mês ficam sempre certos e só a projeção futura é estimada.
6. **Página própria «Empréstimos».** Um empréstimo tem dívida, plano e encargos iniciais, não é só uma recorrência.
7. **Recorrência com o valor do plano em cada mês, e adoção da existente no piloto.** Dá previsões certas e evita conciliar a dobrar.
8. **Desembolso repartido em dívida e encargos iniciais, automaticamente.** Os encargos (728 € no piloto) deixam de ficar fora da DRE.
9. **Validação contra o extrato com aviso, nunca bloqueio.** Diferenças pequenas vêm de arredondamentos ou da Euribor.
10. **A página mostra a dívida em falta, a próxima prestação e os encargos do ano; covenants depois.** Os covenants pedem dados de balanço que a aplicação não tem.
11. **Contrato guardado com acesso restrito.** É o documento de suporte durante todo o empréstimo.
12. **Edição com recálculo dessa data em diante.** Reembolso antecipado e renegociação ficam para depois.
13. **Categoria nova «Juros e encargos de financiamento».** Separa o custo do financiamento das comissões de conta na DRE.
14. **Desenho da página (protótipo, 2026-12-07): variante A — painel + plano em tabela — com o gráfico das prestações da variante B.** Mantém-se:
    - a lista de empréstimos;
    - os 4 cartões (dívida em falta, próxima prestação, 1.ª com capital, juros e encargos do ano);
    - o gráfico de colunas empilhadas (capital, juros, comissões, imposto do selo), **oculto por omissão** e aberto pelo botão «Ver gráfico» no cabeçalho do plano; clicar num mês destaca a linha no plano;
    - a tabela mês a mês com colunas alinhadas e o estado face ao extrato;
    - «Novo empréstimo» numa gaveta de 3 passos (contrato → rever campos → validar com o extrato).

    O protótipo está em `.preview/emp.tsx` do frontend.

## Riscos e questões em aberto

- **Uso interno:** a repartição de juros, comissões, imposto do selo e encargos iniciais serve de controlo de gestão interno, não de registo contabilístico oficial (decisão do utilizador, 2026-12-07: não precisa de validação pela contabilidade).
- **Fórmulas de cálculo:** variam entre bancos (base de dias, arredondamentos, momento de revisão da Euribor, base da comissão de acompanhamento depois do 1.º ano, imposto do selo sobre que parcelas). O piloto foi reproduzido ao cêntimo: prestação de carência de 289,02 € e desembolso de 64 272 €. Outros bancos precisam de casos reais para validar.
- **Data da 1.ª prestação de capital:** depende da «Comunicação da Data de Perfeição» do banco. No piloto, pelo contrato, é 22/01/2027; o utilizador tinha a ideia de que seria em dezembro. Deve poder indicar-se essa data.
- **Datas de cobrança:** quando o vencimento cai em fim de semana ou feriado, a cobrança passa para o dia útil seguinte (no piloto houve débitos a 24/08 e 23/11). A ligação do débito à ocorrência não pode depender do dia exato.
- **IA e conteúdo:** o fornecedor de IA recebe texto contratual da empresa, embora sem dados pessoais. O orçamento e as falhas da IA não podem impedir o registo manual.
- **Transição no piloto:** a recorrência e a regra criadas à mão em 2026-12-07 têm de ser adotadas sem perder as ocorrências de julho a novembro já pagas.

## Próximo passo

Spec técnica (`/to-spec`): camadas do novo módulo, motor do plano com testes do caso piloto ao cêntimo, repartição da ocorrência na DRE e no fluxo de caixa, e adoção da recorrência existente. Se houver dúvidas sobre a página ou o fluxo de revisão dos campos, vale a pena um `/prototype` primeiro.
