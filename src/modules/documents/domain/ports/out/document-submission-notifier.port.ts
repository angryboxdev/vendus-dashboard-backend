import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/**
 * Aviso de que um colaborador enviou um documento no Portal (fica «Em validação»).
 * Quem o recebe (RH/gerente) decide o composition root. Falhar o aviso nunca
 * desfaz o envio.
 */
export interface DocumentSubmissionNotifierPort {
  submitted(org: OrganizationId, info: { employeeId: string; documentId: string; categoryLabel: string }): Promise<void>;
}

/** Sem destinatários configurados (testes, ou módulo montado sem notificações). */
export const NO_SUBMISSION_NOTIFIER: DocumentSubmissionNotifierPort = { submitted: async () => {} };
