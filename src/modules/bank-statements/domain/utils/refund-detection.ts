/**
 * Entradas de dinheiro que parecem devoluções/estornos (2026-12-07). Medido nos extratos da empresa
 * piloto: «OPDE DEVOL COM.» (comissão devolvida), «EST.MAN. CTA» / «EST. IMPOSTO SELO» (estornos),
 * «REVER … Generali» (débito direto revertido), «DEV.TRF.IMED» (transferência devolvida). Estas não
 * ficam «conciliadas sem fatura» na importação — vão para «Por conciliar» para abater à categoria.
 * Só palavras explícitas: «COMPRA …» a crédito NÃO conta — no extrato do cartão de crédito as compras
 * vêm a crédito (medido: 12 compras Makro/Eatz/Auchan do «Cartão Crédito Silver»).
 */
const REFUND_WORDS = new Set([
  "devol", "devolucao", "dev", "est", "estorno", "rever", "reversao", "reemb", "reembolso", "anul", "anulacao",
]);

export function looksLikeRefund(description: string): boolean {
  const tokens = description
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return tokens.some((t) => REFUND_WORDS.has(t));
}
