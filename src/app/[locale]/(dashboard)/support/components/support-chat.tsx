'use client';

import { useEffect, useRef, useState } from 'react';

import { useTranslations } from 'next-intl';

import { Rocket } from 'lucide-react';

import { EmergencySupportNotice } from '@/components/shared/emergency-support-notice';
import { ListEmpty, ListLoading } from '@/components/shared/list-states';
import { toast } from '@/components/shared/toast';

import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useEmergencySupport, useSendSupportMessage, useSupportThread } from '@/hooks/use-support';

import { emergencyPhoneFor } from '@/lib/emergency-support';

import { useAuthStore } from '@/stores/auth-store';

export function SupportChat() {
  const t = useTranslations('support');
  const { formatChatTimestamp } = useLocaleFormat();
  const tCommon = useTranslations('common');
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const organizationId = currentOrganization?.organizationId || '';

  const { data, isLoading, isError, refetch } = useSupportThread(organizationId);
  const sendMessage = useSendSupportMessage(organizationId);
  // Notfall-Support (AGB 18.2): nur mit gebuchter, noch nicht beendeter Veranstaltung.
  const emergency = emergencyPhoneFor(useEmergencySupport(organizationId).data);

  const [draft, setDraft] = useState('');
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messages = data?.messages ?? [];

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 76)}px`;
  }, [draft]);

  if (!organizationId) {
    return (
      <ListEmpty
        title={tCommon('noOrganization.title')}
        description={tCommon('noOrganization.description')}
      />
    );
  }

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sendMessage.isPending) return;
    try {
      await sendMessage.mutateAsync(body);
      setDraft('');
    } catch {
      toast.error(tCommon('saveFailed'));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <>
      <div className="app-page-head">
        <div className="app-page-head__copy">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="app-page-head__title">{t('title')}</h1>
            {data?.prioritySupport && (
              <span
                className="badge badge--success"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Rocket size={12} aria-hidden />
                {t('priorityBadge')}
              </span>
            )}
          </div>
          <p className="app-page-head__sub">
            {data?.prioritySupport ? t('priorityHint') : t('standardHint')}
          </p>
        </div>
      </div>

      {emergency && <EmergencySupportNotice info={emergency} />}

      {isLoading ? (
        <ListLoading />
      ) : isError ? (
        <div
          className="app-card"
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            padding: '48px 24px',
          }}
        >
          <div style={{ color: 'var(--danger)' }}>{tCommon('error')}</div>
          <button className="btn btn--ghost" onClick={() => refetch()}>
            {tCommon('retry')}
          </button>
        </div>
      ) : (
        <div className="app-card chat-card">
          <div className="chat-messages" ref={messagesRef}>
            {messages.length === 0 ? (
              <div className="empty-state" style={{ margin: 'auto' }}>
                <h3 className="empty-state__title">{t('empty.title')}</h3>
                <p className="empty-state__sub">{t('empty.description')}</p>
              </div>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  className={`chat-msg ${message.direction === 'inbound' ? 'chat-msg--out' : 'chat-msg--in'}`}
                >
                  <div className="chat-bubble">{message.body}</div>
                  <div className="chat-meta">
                    {message.senderName} · {formatChatTimestamp(message.createdAt)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="chat-input-row">
            <textarea
              ref={textareaRef}
              className="input chat-textarea"
              rows={1}
              placeholder={t('input.placeholder')}
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="button"
              className="btn btn--primary"
              disabled={!draft.trim() || sendMessage.isPending}
              onClick={handleSend}
            >
              {t('input.send')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
