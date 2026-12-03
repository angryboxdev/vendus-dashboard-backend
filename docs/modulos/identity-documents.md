# Módulo: identity-documents

**Área:** Novo RH · **Estado (README):** active

## Objetivo
«Importar documento» no Novo colaborador: lê o PDF/foto do Cartão de Cidadão, Título de Residência e/ou Passaporte (vários de uma vez) e pré-preenche a identificação da ficha.

## Estado atual
Em produção desde 2026-12-03 (#196/#173, fotos #197/#174); leitura local por OCR no #198. Sem migrações.

## Arquitetura
- Código: `src/modules/identity-documents/`; composição: `identity-documents.module.ts`; documentação detalhada: `src/modules/identity-documents/README.md`.
- Endpoint: `POST /api/novo-rh/identity-documents/read` (`hr.employees` MANAGE) — ver `docs/matriz-autorizacao.md`.

## Dependências
- OCR local: `tesseract.js` + `sharp` (sem chave; nada sai do servidor). Gemini opcional (`GEMINI_API_KEY`) como segunda tentativa. A OpenAI não é usada aqui.
- Relógio do módulo settings e auditoria do módulo audit (via `server.ts`).
- Os ficheiros são guardados depois pelo motor de documentos (`documents`), chamado pelo frontend.

## Regras de negócio
- Só lê; não grava ficheiros nem fichas.
- Leitura por OCR da MRZ, reparada e validada pelos dígitos de controlo; NIF/NISS só com dígito de controlo certo.
- MRZ com dígitos de controlo certos corrige número, datas, sexo e nacionalidade; NIF/NISS inválidos não são sugeridos.
- Vários documentos: MRZ verificada primeiro, depois CC > Passaporte > TR; n.º de identificação CC > TR > Passaporte; diferenças viram conflito para a pessoa escolher.
- Auditoria sem valores pessoais.

## Problemas conhecidos
Ver «Known gaps» no README do módulo (nome sem acentos; OCR real só validado à mão).

## Próximos trabalhos
Nenhum registado.
