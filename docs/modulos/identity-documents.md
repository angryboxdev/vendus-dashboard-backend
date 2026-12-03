# Módulo: identity-documents

**Área:** Novo RH · **Estado (README):** active

## Objetivo
«Importar documento» no Novo colaborador: lê o PDF/foto do Cartão de Cidadão, Título de Residência e/ou Passaporte (vários de uma vez) e pré-preenche a identificação da ficha.

## Estado atual
Em desenvolvimento no ramo `rh-importar-documento` (2026-12-03), nos dois repositórios. Sem migrações.

## Arquitetura
- Código: `src/modules/identity-documents/`; composição: `identity-documents.module.ts`; documentação detalhada: `src/modules/identity-documents/README.md`.
- Endpoint: `POST /api/novo-rh/identity-documents/read` (`hr.employees` MANAGE) — ver `docs/matriz-autorizacao.md`.

## Dependências
- OpenAI (visão) com `OPENAI_API_KEY` / `OPENAI_MODEL_VISION` — a mesma configuração das faturas. Sem chave → 503 `identity_reader_unavailable`.
- Relógio do módulo settings e auditoria do módulo audit (via `server.ts`).
- Os ficheiros são guardados depois pelo motor de documentos (`documents`), chamado pelo frontend.

## Regras de negócio
- Só lê; não grava ficheiros nem fichas.
- MRZ com dígitos de controlo certos corrige número, datas, sexo e nacionalidade; NIF/NISS inválidos não são sugeridos.
- Vários documentos: MRZ verificada primeiro, depois CC > Passaporte > TR; n.º de identificação CC > TR > Passaporte; diferenças viram conflito para a pessoa escolher.
- Auditoria sem valores pessoais.

## Problemas conhecidos
Ver «Known gaps» no README do módulo (sem limite de custo por organização; sem teste com a API real).

## Próximos trabalhos
Nenhum registado.
