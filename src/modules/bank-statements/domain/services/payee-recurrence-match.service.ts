/**
 * Um pagamento justificado por uma regra que não escolheu a recorrência (ex.: «TRF P/ <NOME>» com a
 * regra em «Recibo/comprovativo») ficava «Justificado» sem tocar no salário dessa pessoa, que continuava
 * por pagar no calendário e nas Recorrências (2026-12-10). Aqui encontra-se a recorrência pelo nome de
 * quem recebe — só quando há exatamente uma que corresponde.
 */
export interface PayeeRecurrence {
  id: string;
  payeeName: string;
}

const STOPWORDS = new Set(["DE", "DA", "DO", "DAS", "DOS", "E", "LDA", "SA", "UNIPESSOAL"]);

function tokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

/**
 * O nome corresponde quando a descrição tem o 1.º nome e, num nome com várias palavras, pelo menos mais
 * uma (o banco corta os nomes compridos: «KLEITON KETANE DE SOUSA CARLOS MABJ»).
 */
export function payeeNameMatches(description: string, payeeName: string): boolean {
  const name = tokens(payeeName);
  if (name.length === 0) return false;
  const desc = new Set(tokens(description));
  if (!desc.has(name[0]!)) return false;
  if (name.length === 1) return true;
  return name.slice(1).some((t) => desc.has(t));
}

/** A recorrência de quem recebe, se só uma corresponder à descrição do movimento. */
export function matchPayeeRecurrence(description: string, recurrences: PayeeRecurrence[]): string | null {
  const hits = recurrences.filter((r) => payeeNameMatches(description, r.payeeName));
  return hits.length === 1 ? hits[0]!.id : null;
}
