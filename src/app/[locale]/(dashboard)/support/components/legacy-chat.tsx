'use client';

import { useTranslations } from 'next-intl';

import { ArrowLeft } from 'lucide-react';

import { useLocaleFormat } from '@/hooks/use-locale-format';

import type { SupportMessage } from '@/types/support';

/** The earlier support chat (before the ticket system), read-only. */
export function LegacyChat({
  messages,
  onBack,
}: {
  messages: SupportMessage[];
  onBack: () => void;
}) {
  const t = useTranslations('support.tickets');
  const { formatChatTimestamp } = useLocaleFormat();
  return (
    <div className="app-card chat-card support-conversation" data-testid="legacy-chat">
      <div className="support-conversation__head">
        <button type="button" className="btn btn--ghost btn--sm support-back" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden />
          <span>{t('back')}</span>
        </button>
        <div className="support-conversation__title">
          <h2>{t('legacyChat.title')}</h2>
          <p className="support-muted">{t('legacyChat.hint')}</p>
        </div>
      </div>
      <div className="chat-messages">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`chat-msg ${message.direction === 'inbound' ? 'chat-msg--out' : 'chat-msg--in'}`}
          >
            <div className="chat-bubble">{message.body}</div>
            <div className="chat-meta">
              {message.senderName} · {formatChatTimestamp(message.createdAt)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
