import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Faturas por email (módulo invoice-email-intake, ligado em server.ts): um PDF recebido entra pelo MESMO
 * import das faturas — rascunho «Por rever» no Financeiro (`finance`) ou, para quem só usa o Stock, pelo import
 * do Stock («Compras por rever», `stock`). Nunca confirma, paga nem mexe no stock.
 */
export interface ImportInvoiceFromEmailCommand {
  organizationId: OrganizationId;
  destination: "finance" | "stock";
  fileBuffer: Buffer;
  filename: string;
  /** Fila de documentos recebidos (fase 3): tipo do ficheiro (PDF, JPG ou PNG). Por omissão, PDF. */
  mimeType?: string;
  /** Quem carregou (auditoria). Por omissão, «email». */
  actor?: string;
  /** Marcar a fatura como recebida por email. Por omissão, sim (só a fila de carregamentos diz que não). */
  markEmailIntake?: boolean;
  /** «É fatura — ler com IA»: ler mesmo sem QR da AT. */
  allowAiWithoutQr?: boolean;
}

export type ImportInvoiceFromEmailResult =
  /** Rascunho novo (ou rascunhos, num documento de pagamento com várias faturas). */
  | { outcome: "imported"; invoiceIds: string[]; reading?: { source: "deterministic" | "ai"; aiCalls: number }; linesPending?: boolean; /** Aviso da leitura a mostrar na fila (ex.: fotografia sem QR lida pela IA). */ warning?: string }
  /** Já existia (mesmo ficheiro, mesma identidade fiscal, ou já no Stock): nada é criado. */
  | { outcome: "duplicate"; invoiceId: string | null; message: string }
  /** Não é para importar (documento de cobrança AT/SS, não é fatura, sem linhas para o Stock). */
  | { outcome: "rejected"; code: "payment_document" | "not_invoice" | "no_lines" | "no_qr" | "unreadable"; message: string }
  /** Falha passageira (ex.: orçamento diário da IA esgotado): tentar mais tarde. */
  | { outcome: "retry_later"; message: string };

export interface ImportInvoiceFromEmailPort {
  execute(command: ImportInvoiceFromEmailCommand): Promise<ImportInvoiceFromEmailResult>;
}
