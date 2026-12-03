# Module: identity-documents

> Status: active
> Last updated: 2026-12-03 (leitura local por OCR; OpenAI retirada)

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

Lê ficheiros de identificação por OCR local (MRZ validada pelos dígitos de
controlo; Gemini opcional como segunda tentativa) e devolve uma sugestão de campos para a ficha. **Não grava
nada**: nem ficheiros nem fichas — a ficha é criada pelo módulo `people` e
os ficheiros são guardados pelo motor de documentos (`documents`), ambos
chamados pelo frontend depois de a pessoa confirmar.

## Domain concepts

- `RawDocumentReading` — o que o leitor devolve, tal como impresso.
- `parseMrz` (`services/mrz.ts`) — TD3 (passaporte, 2×44) e TD1 (cartões, 3×30), ICAO 9303: dígitos de controlo (7-3-1), número longo nos dados opcionais (TD1), século da data de nascimento (nunca no futuro).
- `kindFromMrz` — tipo pelo código da MRZ quando a IA não o reconhece (ex.: só o verso numa foto): `P…` passaporte; TD1 emitido por PRT: `IR` Título de Residência, `I`/`ID` Cartão de Cidadão.
- `ocr-text.ts` (texto do OCR, puro): `looksLikeMrzLine`, `repairMrz` (preenchimento «<» lido como K/L/C/X, caracteres a mais, letras em posições de dígitos O→0/I→1/S→5…, dígito composto ilegível recuperado pelos dígitos de controlo), `pickPersonalNumbers` (votação só entre NIF/NISS válidos), `kindFromText`.
- `normalizeReading` — valida datas, NIF português (módulo 11), NISS (11 dígitos com dígito de controlo, pesos 29…2), código de país → alfa-2 (`toAlpha2`, incl. `D`, `GBD`, `RKS`), nomes com maiúscula inicial e partículas em minúsculas («João da Silva»). **MRZ que confere prevalece** sobre a zona visual em número, datas, sexo e nacionalidade (com aviso); os nomes ficam os da zona visual (têm acentos), com aviso se não conferirem. Avisa documento caducado e ficheiro que não é CC/TR/Passaporte. Valores inválidos não são sugeridos.
- `mergeReadings` — junta vários documentos: cada campo vem do documento mais fiável (MRZ verificada, depois CC > Passaporte > TR); o **número de identificação** segue CC > TR > Passaporte (para estrangeiros, o TR). Valores diferentes → `conflicts` (nomes comparados sem acentos/maiúsculas; o número de identificação nunca é conflito). **Nomes**: primeiro os impressos (`namesFromPrint`) e, entre grafias iguais, a com acentos — a MRZ do verso não os tem. Frente e verso em ficheiros separados são duas leituras do mesmo documento e juntam-se aqui (nome/validade da frente, NIF/NISS/MRZ do verso).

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

- `FallbackIdentityReaderAdapter` — leitores por ordem: **OCR local primeiro**, depois o Gemini **só se houver** `GEMINI_API_KEY`; se um falhar, tenta o seguinte; no fim fica o erro mais útil (o do ficheiro antes de «chave recusada»).
- `LocalOcrIdentityReaderAdapter` — **sem IA nem chave, nada sai do servidor**: `tesseract.js` (dados do idioma `eng` descarregados uma vez para a pasta temporária) + `sharp` (orientação EXIF, cinzento, contraste, 2400 px). Procura a MRZ (roda 180°/90°/270° se a foto estiver de lado), repara-a (`repairMrz`) e valida-a; no verso do CC/TR lê a faixa acima da MRZ só com dígitos, em várias variantes (ampliação × contraste), e aceita NIF/NISS apenas com dígito de controlo certo (pára quando cada um tem 2 leituras iguais). Sem MRZ (ex.: só a frente) reconhece o tipo pelo texto (`kindFromText`) para o ficheiro ir junto. PDF → páginas com `pdf-to-img`. Um worker em fila, libertado após 2 min parado.
- `GeminiIdentityReaderAdapter` — opcional (inativo sem `GEMINI_API_KEY`): Gemini `generateContent` por HTTP, PDF/fotos inline, chave só no cabeçalho.
- Relógio: `OrganizationTimezoneClock` (settings); auditoria: `auditModule.recorder` — ligados no `server.ts`.

## Design decisions (ADR summary)

- ~~IA da OpenAI, como as faturas~~ (primeira versão, 2026-12-03): substituída pela leitura local (ver acima).
- **Guardar os PDFs na ficha** (decisão do utilizador, 2026-12-03): feito pelo frontend no endpoint já existente `POST /api/novo-rh/people/:id/documents` (categoria `cartao_cidadao` / `titulo_residencia` / `passaporte`, `mandatory=true`, validade lida) — cumpre o requisito «Documento de identificação» e ativa os avisos de validade. Desmarcável no resumo.
- **Leitura local por OCR em vez de IA** (2026-12-03, decisão do utilizador; substitui a OpenAI, cuja chave é só para o chat): o «Importar documento» em produção falhava com «chave recusada». Testado antes de publicar com a foto real do utilizador (TR, frente e verso em JPEG): 8/8 campos certos (nome, apelido, nascimento, sexo, nacionalidade, n.º do documento, NIF, NISS) em ~6 s. Bibliotecas novas aprovadas: `tesseract.js`, `sharp`. Vantagem RGPD: o documento não sai do servidor. Limites: o nome vem da MRZ (sem acentos — corrigir à mão se preciso); fotos muito desfocadas podem não ler.
- **Fotos de telemóvel e frente/verso separados** (2026-12-03, a pedido do utilizador após o primeiro teste real falhar): o documento pode chegar por foto ou PDF, junto ou separado. A instrução da IA descreve o verso do TR/CC; o tipo também se deduz da MRZ; o erro deixou de ser genérico para se saber a causa.
- **Rota fora de `/novo-rh/people`**: esse prefixo exige `Idempotency-Key` e guarda a resposta na tabela de idempotência; aqui a resposta tem dados pessoais e não deve ficar guardada.
- **MRZ como verificação, não como fonte única**: a IA transcreve a MRZ e o domínio confere os dígitos; só uma MRZ que confere corrige a zona visual. Nomes da MRZ não têm acentos (e são cortados), por isso nunca substituem os impressos.
- **Sem gravação aqui**: ler ≠ criar. A ficha e os documentos continuam a passar pelas regras e permissões dos módulos `people` e `documents`.

## How to test

- `npx jest --config jest.config.cjs src/modules/identity-documents` (domínio com os espécimes da ICAO 9303, caso de uso com fakes, parsing da resposta do modelo).

## Known gaps / open debt

- O OCR real não corre nos testes automáticos (descarrega os dados do idioma e é lento); foi validado à mão com uma foto real, fora do repositório. Usar só documentos de teste para novas validações.
- Nome sem acentos (vem da MRZ); a frente só serve para identificar o tipo.
- Sem limite de custo/uso por organização (as faturas têm `ai-budget`); o limite atual é 5 ficheiros × 4 páginas por pedido.
- O Título de Residência não traz a morada; a morada continua à mão.
