/**
 * Erro cuja mensagem pode ser mostrada ao usuário final no chat.
 * Qualquer outra exceção vira uma mensagem genérica — stack trace e detalhe
 * de banco não vão para o WhatsApp de ninguém.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

/** Regra de negócio violada: aluno sem plano ativo, sem assinatura, etc. */
export class DomainError extends UserFacingError {}

/** O usuário pediu algo que o perfil dele não permite. */
export class ForbiddenError extends UserFacingError {}

/** The feature is intentionally fail-closed while its database dependency is unavailable. */
export class ServiceUnavailableError extends Error {
  constructor(message = 'serviço temporariamente indisponível') {
    super(message);
    this.name = 'ServiceUnavailableError';
  }
}

export function toUserMessage(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  return 'Tive um problema aqui do meu lado. Já registrei o erro — tente de novo em instantes.';
}
