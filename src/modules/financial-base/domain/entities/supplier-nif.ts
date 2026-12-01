/**
 * Identidade do fornecedor (CONTEXT.md «Fornecedor»): um NIF = um fornecedor por organização.
 * Guarda-se sempre normalizado — sem espaços, pontos nem hífens, em maiúsculas — para que a
 * unicidade e as procuras por NIF (importação de faturas) comparem o mesmo texto. Vazio → sem NIF.
 */
export function normalizeSupplierNif(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const nif = raw.replace(/[\s.\-]/g, "").toUpperCase();
  return nif.length > 0 ? nif : null;
}
