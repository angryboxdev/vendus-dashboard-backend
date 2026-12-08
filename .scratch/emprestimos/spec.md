# Empréstimos — spec técnica

Status: spec
Data: 2026-12-07
Intenção: `intent.md` (decisões 1–14). Protótipo da página: frontend `.preview/emp.tsx` (variante A + gráfico da B, oculto por omissão).

## Visão geral

Novo módulo hexagonal `loans`, no backend e no frontend. Um **empréstimo** guarda os campos do contrato e o seu **plano de prestações**, calculado de forma determinística. Liga-se a três coisas:

- uma **recorrência** («Prestação») e ao seu **movimento recorrente** na conta, para pagar as ocorrências e prever valores;
- ao **movimento do desembolso**;
- ao **fluxo de caixa e à DRE**, por uma porta que dá a **repartição** de cada prestação paga.

O extrato manda (ADR-0047). Os juros reais de um mês são o débito menos o capital, as comissões e o imposto do selo do plano.

## Domínio (`src/modules/loans/domain`)

### Entidades

- **`LoanTerms`** (value object): os campos do contrato.
  - montante;
  - taxa: `fixed` ou `variable` (componente fixa + indexante, nome do indexante, valor na contratação, TAN na contratação);
  - carência (meses), prazo de amortização (meses);
  - modalidade: `equal_capital` (capital igual + juros) ou `annuity` (prestação constante, método francês);
  - data de contratação, data da 1.ª prestação, dia de vencimento;
  - comissões: contratação (% e mínimo), acompanhamento (%/ano e mínimo), processamento por prestação;
  - imposto do selo: % sobre o crédito e % sobre juros e comissões.

  Valida que montante e prazos são positivos e que o dia de vencimento está entre 1 e 31.
- **`Loan`**: id, nome, banco, produto, referência, conta à ordem, `terms`, ligações (`recurrenceId`, `ruleId`, `disbursementMovementId`, caminho do contrato) e estado (`active` | `closed`).
- **`Installment`**: n.º, vencimento, fase (`grace` | `amortization`), capital, juros, comissões, selo, total, dívida após, mais o que veio do extrato (movimento, data e valor real).

### Serviços (puros)

- **`buildSchedule(terms, rateChanges?)`** → `Installment[]`. Regras, todas confirmadas no piloto:
  - **Juros do mês:** dívida × TAN ÷ 12, com arredondamento ao cêntimo.
  - **Comissão de acompanhamento:** máx(% × base, mínimo) ÷ 12. A base é o capital em dívida no início de cada anuidade.
  - **Processamento:** fixo por prestação.
  - **Imposto do selo:** arredondado à parte sobre os juros e sobre as comissões.
  - **Carência:** sem capital.
  - **`equal_capital`:** capital = montante ÷ n.º de prestações; a última acerta o resto.
  - **`annuity`:** prestação constante pela fórmula francesa.
  - **Vencimento:** ao dia indicado; sábado ou domingo passam para o dia útil seguinte (sem feriados na V1; a ligação ao débito tolera a diferença).
  - **Mudanças de taxa** (`{desde, tan}`): aplicam-se aos meses a partir dessa data.
- **`openingCharges(terms)`** → comissão de contratação, selo da comissão, selo do crédito e valor líquido creditado.
- **`splitDebit(installment, debitCents)`** → `{capital, juros, comissões, selo}` em cêntimos. O capital, as comissões e o selo vêm do plano; os juros são o resto. Se o resto der negativo, ou se o débito se afastar do total previsto mais do que a tolerância (2 € ou 2 %), sai `divergent: true`, com a repartição pelo plano em proporção.
- **`inferRate(installment, debitCents, debtBefore)`** → TAN implícita (juros reais × 12 ÷ dívida), usada para projetar os meses seguintes quando o débito real difere.
- **`matchInstallments(schedule, debits)`** → para cada débito da conta com o texto da regra, a prestação desse mês: mesmo mês do vencimento, ou o seguinte até 5 dias depois por causa dos fins de semana. Mostra a diferença ao cêntimo.

### Testes do piloto (fixos, ao cêntimo)

| Caso | Valor esperado |
|---|---|
| Prestação de carência | 289,02 € (juros 219,59 + selo 8,78 + acompanhamento 54,17 + processamento 4,15 + selo 2,33) |
| Encargos de abertura | 65 000 − 325 − 13 − 390 = 64 272,00 € |
| 1.ª prestação com capital (22/01/2027) | 1 492,72 € |
| 13.ª prestação | 1 461,09 € (a comissão de acompanhamento passa a ter base na dívida da 2.ª anuidade) |
| Última prestação | 1 230,65 € (acerto do capital) |
| Vencimentos ao fim de semana | 22/08/2026 → 24/08; 22/11/2026 → 23/11 |

## Portas

### Entrada (casos de uso)

- `CreateLoan`: termos + conta + opções de adoção (`recurrenceId`, `ruleId` existentes). Faz, por esta ordem:
  - garante as categorias;
  - cria ou adota a recorrência e escreve o valor previsto de cada ocorrência futura;
  - cria ou adota o movimento recorrente (texto, conta, sem valor fixo, justificação contrato/recorrência, sem categoria própria, porque a repartição vem do plano);
  - liga o desembolso;
  - grava o plano.
- `PreviewLoan`: termos + conta → plano + comparação com os débitos já importados. Não grava nada; serve o 3.º passo da gaveta.
- `ListLoans` e `GetLoan`: lista com dívida em falta, próxima prestação, termo e % pago; detalhe com os 4 cartões e o plano com o estado de cada mês.
- `UpdateLoanTerms`: recalcula a partir de uma data; os meses passados ou conciliados ficam intocados.
- `ReadLoanContract`: PDF → campos sugeridos + frase de onde saiu cada campo (F5).
- `GetInstallmentSplits` (para o cash-flow): `occurrenceId + débito` → repartição em cêntimos com as categorias. Mais `openingChargesFor(período)` → encargos iniciais como custos da DRE.

### Saída

| Porta | Para quê | Implementação |
|---|---|---|
| `LoanRepository` | guardar empréstimos e prestações | Supabase, tabelas novas |
| `AccountDebitsRead` | débitos da conta com o texto da regra; crédito do desembolso | bank-statements, leitura |
| `RecurrenceProvision` | criar ou adotar a recorrência e o movimento recorrente; escrever o previsto de cada ocorrência | portas do payable-recurrences e do bank-statements, ligadas no composition root |
| `LoanCategories` | encontrar por código «FDR.04» (Empréstimos) e «Juros e encargos de financiamento»; criar a segunda se faltar | financial-base |
| `ContractTextReader` | texto do PDF por página | pdfjs, como nos extratos |
| `ContractFieldExtractor` | campos a partir do texto das Condições Particulares | OpenAI, como nas faturas, com esquema JSON |
| `ContractStorage` | guardar o PDF em privado | Supabase Storage, como os documentos das faturas |

## Dados (migração)

- **`loans`:**
  - `id`, `org_id`, `name`, `bank_name`, `product`, `reference`, `bank_account_id`;
  - termos: `principal_cents`, `rate_kind`, `fixed_spread_pct`, `index_name`, `index_pct`, `tan_pct`, `grace_months`, `amortization_months`, `modality`, `contract_date`, `first_due_date`, `due_day`;
  - comissões e selo: `opening_fee_pct`, `opening_fee_min_cents`, `monitoring_fee_pct`, `monitoring_fee_min_cents`, `processing_fee_cents`, `stamp_credit_pct`, `stamp_fees_pct`;
  - ligações e estado: `recurrence_id`, `rule_id`, `disbursement_movement_id`, `contract_path`, `status`, `created_at`, `updated_at`.
  - RLS por organização (padrão do projeto).
- ~~**`loan_installments`**~~ — **não se criou** (decisão da F2): o plano calcula-se na leitura e as ligações aos débitos também. Ficou só `loans` + `loan_rate_changes`. Campos previstos que ficaram por criar:
  - `id`, `org_id`, `loan_id`, `n`, `due_date`, `phase`;
  - valores: `capital_cents`, `interest_cents`, `fees_cents`, `stamp_cents`, `total_cents`, `debt_after_cents`;
  - extrato: `occurrence_id`, `movement_id`, `actual_cents`;
  - `unique(loan_id, n)`.
- **`loan_rate_changes`:** `loan_id`, `effective_from`, `tan_pct`, `source` (`manual` | `inferred`).

## Fluxo de caixa e DRE (`cash-flow`)

- **Fontes das ocorrências:** `ExpenseSources.occurrences` ganha `split?: { groupId, categoryId, cents }[]`. O adaptador de fontes pede ao `GetInstallmentSplits` a repartição das ocorrências que são de empréstimos, com o valor do débito ligado.
- **`categorizeDebit`:** um débito ligado a uma ocorrência com `split` usa-o, por cima da categoria própria do movimento.
  - O capital fica no grupo FDR, por isso sai das despesas do fluxo de caixa e da operação na DRE, como hoje.
  - Juros, comissões e selo vão para «Juros e encargos de financiamento» (tipo `financial`), sem IVA.
- **DRE:** recebe os encargos iniciais do empréstimo no mês da contratação, como custo financeiro (nova fonte `loanCharges`). O crédito do desembolso continua `emprestimo_financiamento`, fora do fluxo de caixa.
- **README do cash-flow:** retirar a limitação «uma prestação única… fica toda de fora até ser repartida».

## Frontend (`src/modules/loans`, Financeiro V2)

- **Rota e navegação:** `/prototipo/financeiro/emprestimos`, separador «Empréstimos» na barra do Financeiro V2.
- **Página (variante A):**
  - lista de empréstimos;
  - 4 cartões: dívida em falta, próxima prestação, 1.ª com capital, juros e encargos do ano;
  - «Plano mês a mês» com colunas alinhadas e estado (Bate ao cêntimo / Diferença / Previsto);
  - botão «Ver gráfico», que mostra o gráfico das prestações (oculto por omissão); clicar num mês destaca a linha.
- **Gaveta «Novo empréstimo»:**
  1. contrato (opcional; sem ficheiro → formulário vazio);
  2. rever campos (com a frase de origem quando lido);
  3. validar com o extrato (`PreviewLoan`).
  - Ao gravar: `CreateLoan`, adotando a recorrência e a regra existentes quando o texto e a conta coincidem.

## Fases (tickets em `issues/`)

1. **F1 — Motor do plano** (domínio puro + testes do piloto). Sem BD.
2. **F2 — Persistência e API** (migração, repositório, casos de uso, rotas, recorrência e regra, categorias).
3. **F3 — Repartição no fluxo de caixa e na DRE.**
4. **F4 — Página no frontend** (variante A + gráfico oculto + gaveta com formulário).
5. **F5 — Leitura do contrato** (texto → Condições Particulares sem partes → IA → campos com origem; guardar o PDF).
6. **Piloto** — criar o empréstimo da CGD adotando a recorrência e a regra de 2026-12-07. É uma alteração de dados em produção: só com ordem explícita.

A migração (F2) e as publicações seguem a regra do projeto: só com aprovação explícita.

## Fora de âmbito

O mesmo da intenção: leasing/ALD, reembolso antecipado, renegociação, covenants, importação do plano do banco, feriados no cálculo do vencimento.
