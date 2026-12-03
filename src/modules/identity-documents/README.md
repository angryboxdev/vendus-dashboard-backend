# Module: identity-documents

> Status: active
> Last updated: 2026-12-03

---

## What it is and what it's for (business perspective)

Novo RH → Colaboradores → **Novo colaborador → «Importar documento»**. Quem
cria a ficha escolhe o PDF (ou foto) do Cartão de Cidadão, do Título de
Residência e/ou do Passaporte — vários de uma vez — e a identificação fica
preenchida sozinha: nome, apelido, data de nascimento, género,
nacionalidade, número do documento, NIF e NISS (estes dois só se estiverem
impressos, como no verso do CC).

**The problem it solves:**
Copiar à mão dados de identificação de trabalhadores (muitos estrangeiros,
com passaporte + TR) é lento e dá erros num número ou numa data.

**The flow from the business's point of view:**

```
RH                                         Sistema
──────────────────────                     ──────────────────────
1. «Novo colaborador» → «Escolher
   ficheiros» (passaporte + título)    →   2. Lê os documentos e confere a
                                              zona de leitura ótica (MRZ)
                                       ←   3. Preenche os campos; mostra
                                              validade, avisos e conflitos
4. Confirma/corrige, escolhe o valor
   certo nos conflitos, completa NIF,
   admissão e centro
5. «Criar colaborador»                 →   6. Cria a ficha e guarda cada PDF
                                              em Documentos (CC/TR/Passaporte)
                                              com a validade lida
```

**Key concepts for the business:**

- **Documento lido** — um documento encontrado num ficheiro (um PDF pode ter frente e verso, ou mais de um documento).
- **MRZ (zona de leitura ótica)** — as linhas com «<» no fundo do passaporte e no verso do CC/TR. Têm dígitos de controlo: quando conferem, o documento aparece como «Verificado».
- **Conflito** — dois documentos com valores diferentes no mesmo campo (ex.: data de nascimento); o sistema sugere o mais fiável e a pessoa escolhe.

---

## Technical purpose

Lê ficheiros de identificação com a IA de visão (o mesmo fornecedor/chave
das faturas) e devolve uma sugestão de campos para a ficha. **Não grava
nada**: nem ficheiros nem fichas — a ficha é criada pelo módulo `people` e
os ficheiros são guardados pelo motor de documentos (`documents`), ambos
chamados pelo frontend depois de a pessoa confirmar.

## Domain concepts

- `RawDocumentReading` — o que o leitor devolve, tal como impresso.
- `parseMrz` (`services/mrz.ts`) — TD3 (passaporte, 2×44) e TD1 (cartões, 3×30), ICAO 9303: dígitos de controlo (7-3-1), número longo nos dados opcionais (TD1), século da data de nascimento (nunca no futuro).
- `normalizeReading` — valida datas, NIF português (módulo 11), NISS (11 dígitos), código de país → alfa-2 (`toAlpha2`, incl. `D`, `GBD`, `RKS`), nomes com maiúscula inicial e partículas em minúsculas («João da Silva»). **MRZ que confere prevalece** sobre a zona visual em número, datas, sexo e nacionalidade (com aviso); os nomes ficam os da zona visual (têm acentos), com aviso se não conferirem. Avisa documento caducado e ficheiro que não é CC/TR/Passaporte. Valores inválidos não são sugeridos.
- `mergeReadings` — junta vários documentos: cada campo vem do documento mais fiável (MRZ verificada, depois CC > Passaporte > TR); o **número de identificação** segue CC > TR > Passaporte (para estrangeiros, o TR). Valores diferentes → `conflicts` (nomes comparados sem acentos/maiúsculas; o número de identificação nunca é conflito).

## Ports

### Input (use cases)

- `ReadIdentityDocumentsPort` / `ReadIdentityDocumentsUseCase` — 1 a 5 ficheiros PDF/JPG/PNG; lê-os em paralelo (um que falhe fica com aviso e não deita os outros abaixo); junta; audita.

### Output (domain dependencies)

- `IdentityDocumentReaderPort` — lê um ficheiro e devolve os documentos encontrados (`available` = há chave).
- `IdentityClockPort` — hoje no fuso da organização.
- `IdentityReadAuditPort` — registo `identity_documents.read` com quantos ficheiros e de que tipo, **nunca os valores lidos**.

## Adapters

### Input

- `IdentityDocumentsController` → `POST /api/novo-rh/identity-documents/read` (multipart, campo `files`, até 5 × 20 MB; `hr.employees` MANAGE). Erros RFC 7807: 400 `validation_error`, 503 `identity_reader_unavailable`. `Cache-Control: no-store`.

### Output

- `OpenAiIdentityReaderAdapter` — OpenAI Chat Completions com imagens (`OPENAI_MODEL_VISION`, por omissão `gpt-4o`), `response_format: json_object`, temperatura 0. PDF → PNG por página com `pdf-to-img` (no máximo 4 páginas), em memória.
- Relógio: `OrganizationTimezoneClock` (settings); auditoria: `auditModule.recorder` — ligados no `server.ts`.

## Design decisions (ADR summary)

- **IA da OpenAI, como as faturas** (decisão do utilizador, 2026-12-03): funciona com digitalizações e fotos, sem dependências novas. Implica enviar a imagem do documento de identificação à OpenAI (dados pessoais — RGPD): o ficheiro só passa em memória, não é guardado nem registado em logs, e a auditoria não leva valores. Alternativa rejeitada: OCR local (dependência nova, muito menos fiável em digitalizações).
- **Guardar os PDFs na ficha** (decisão do utilizador, 2026-12-03): feito pelo frontend no endpoint já existente `POST /api/novo-rh/people/:id/documents` (categoria `cartao_cidadao` / `titulo_residencia` / `passaporte`, `mandatory=true`, validade lida) — cumpre o requisito «Documento de identificação» e ativa os avisos de validade. Desmarcável no resumo.
- **Rota fora de `/novo-rh/people`**: esse prefixo exige `Idempotency-Key` e guarda a resposta na tabela de idempotência; aqui a resposta tem dados pessoais e não deve ficar guardada.
- **MRZ como verificação, não como fonte única**: a IA transcreve a MRZ e o domínio confere os dígitos; só uma MRZ que confere corrige a zona visual. Nomes da MRZ não têm acentos (e são cortados), por isso nunca substituem os impressos.
- **Sem gravação aqui**: ler ≠ criar. A ficha e os documentos continuam a passar pelas regras e permissões dos módulos `people` e `documents`.

## How to test

- `npx jest --config jest.config.cjs src/modules/identity-documents` (domínio com os espécimes da ICAO 9303, caso de uso com fakes, parsing da resposta do modelo).

## Known gaps / open debt

- A chamada real à OpenAI não tem teste automático (precisa de chave e de documentos reais — usar só documentos de teste/espécimes, nunca de colaboradores, fora do repositório).
- Sem limite de custo/uso por organização (as faturas têm `ai-budget`); o limite atual é 5 ficheiros × 4 páginas por pedido.
- O Título de Residência não traz a morada; a morada continua à mão.
