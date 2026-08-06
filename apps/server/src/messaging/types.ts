import type { ChannelKind } from '../lib/db.js';

/**
 * Mensagem já normalizada. Telegram e WhatsApp entregam formatos bem
 * diferentes; tudo além deste ponto trabalha só com este tipo, e é por isso
 * que a lógica de negócio é escrita uma vez e roda nos dois canais.
 */
export interface InboundMessage {
  channel: ChannelKind;
  /** Telegram: user id. WhatsApp: telefone E.164 sem '+'. */
  externalId: string;
  displayName?: string;
  text: string;
  /** Preenchido quando o usuário toca num botão, não quando digita. */
  callbackData?: string;
  media?: { kind: 'image' | 'audio' | 'document'; providerId: string; mimeType?: string; durationSeconds?: number };
  providerMessageId?: string;
  receivedAt: Date;
  raw: unknown;
}

export interface ReplyButton {
  /** Texto visível. WhatsApp limita a 20 caracteres — o adapter trunca. */
  label: string;
  /** Identificador estável lido pelo roteador. Ex.: 'menu:checkin'. */
  data: string;
}

export interface OutboundMessage {
  text: string;
  /**
   * Botões. Telegram aceita teclado inline sem limite prático; WhatsApp Cloud
   * aceita no máximo 3 reply buttons, ou uma lista de até 10 itens. O adapter
   * escolhe o formato e degrada para texto numerado quando não cabe.
   */
  buttons?: ReplyButton[];
  /** Markdown leve; cada adapter converte para o dialeto que aceita. */
  parseMode?: 'plain' | 'markdown';
  document?: { filename: string; content: Buffer; mimeType: string };
}

export interface ChannelAdapter {
  readonly kind: ChannelKind;
  send(externalId: string, message: OutboundMessage): Promise<{ providerMessageId?: string }>;
  /** Retorna false quando o canal está fora da janela permitida (WhatsApp 24h). */
  canSendFreeform(externalId: string): Promise<boolean>;
}
