'use client';

import { useEffect, useRef, useState } from 'react';

import { useTranslations } from 'next-intl';

import { ArrowLeft, Paperclip } from 'lucide-react';

import { ListError, ListLoading } from '@/components/shared/list-states';
import { toast } from '@/components/shared/toast';

import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useReplySupportTicket, useSupportTicket } from '@/hooks/use-support';

import { supportApi } from '@/lib/api-client';
import { saveBlob } from '@/lib/dsfinvk';
import { formatFileSize, type SupportFileProblem } from '@/lib/support-attachments';

import { useAuthStore } from '@/stores/auth-store';

import type { SupportTicketAttachment, SupportTicketMessage } from '@/types/support';

import { ArticleHtml } from './article-html';
import { attachmentError } from './new-ticket-form';
import { SupportFilePicker } from './support-file-picker';
import { TicketStatusBadge } from './ticket-badges';
import { classes, displayTicketTitle } from './ticket-title';

export function TicketConversation({
  organizationId,
  ticketId,
  onBack,
}: {
  organizationId: string;
  ticketId: string;
  onBack: () => void;
}) {
  const t = useTranslations('support.tickets');
  const tCommon = useTranslations('common');
  const { formatChatTimestamp } = useLocaleFormat();
  const organizationName = useAuthStore((state) => state.currentOrganization?.organization?.name);
  const { data: ticket, isLoading, isError, refetch } = useSupportTicket(organizationId, ticketId);
  const reply = useReplySupportTicket(organizationId, ticketId);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileProblem, setFileProblem] = useState<SupportFileProblem | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ticket?.messages.length, ticketId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  if (isLoading) return <ListLoading />;
  if (isError || !ticket) return <ListError onRetry={() => refetch()} />;

  const send = async () => {
    const body = draft.trim();
    if (!body || reply.isPending) return;
    try {
      await reply.mutateAsync({ body, files });
      setDraft('');
      setFiles([]);
      setFileProblem(null);
    } catch (error) {
      toast.error(attachmentError(error, t) ?? tCommon('saveFailed'));
    }
  };

  const download = async (message: SupportTicketMessage, attachment: SupportTicketAttachment) => {
    try {
      const file = await supportApi.ticketAttachment(
        organizationId,
        ticketId,
        message.id,
        attachment.id
      );
      saveBlob(file.blob, attachment.filename);
    } catch {
      toast.error(t('conversation.attachmentFailed'));
    }
  };

  const metaLine = (message: SupportTicketMessage) => {
    const who =
      message.author === 'support'
        ? t('conversation.support')
        : message.own
          ? t('conversation.you')
          : (message.authorName ?? t('conversation.organization'));
    const parts = [who, formatChatTimestamp(message.createdAt)];
    if (message.channel === 'email') parts.push(t('conversation.viaEmail'));
    if (message.delivery === 'pending') parts.push(t('conversation.pendingMessage'));
    if (message.delivery === 'mailed') parts.push(t('conversation.mailedMessage'));
    return parts.join(' · ');
  };

  return (
    <div className="app-card chat-card support-conversation" data-testid="ticket-conversation">
      <div className="support-conversation__head">
        <button type="button" className="btn btn--ghost btn--sm support-back" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden />
          <span>{t('back')}</span>
        </button>
        <div className="support-conversation__title">
          <h2>{displayTicketTitle(ticket.title, organizationName)}</h2>
          <div className="support-conversation__meta">
            <TicketStatusBadge
              status={ticket.status}
              delivery={ticket.delivery}
              answered={ticket.answered}
            />
            {ticket.number && <span className="support-number">#{ticket.number}</span>}
            {ticket.createdByName && !ticket.own && (
              <span className="support-muted">
                {t('createdBy', { name: ticket.createdByName })}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="chat-messages" ref={messagesRef}>
        {ticket.historyUnavailable && (
          <div className="oe-banner oe-banner--warn" role="status">
            <div>{t('conversation.historyUnavailable')}</div>
          </div>
        )}
        {ticket.messages.map((message) => (
          <div
            key={message.id}
            className={classes(
              'chat-msg',
              message.author === 'customer' ? 'chat-msg--out' : 'chat-msg--in',
              message.delivery !== 'delivered' && 'chat-msg--pending'
            )}
            data-testid={`message-${message.author}`}
          >
            <div className="chat-bubble chat-bubble--html">
              <ArticleHtml
                html={message.html}
                organizationId={organizationId}
                ticketId={ticketId}
                articleId={message.id}
              />
              {message.attachments.length > 0 && (
                <div className="support-attachments">
                  {message.attachments.map((attachment) => (
                    <button
                      key={attachment.id}
                      type="button"
                      className="support-attachment"
                      onClick={() => download(message, attachment)}
                    >
                      <Paperclip size={12} aria-hidden />
                      <span className="support-attachment__name">{attachment.filename}</span>
                      {attachment.size ? (
                        <span className="support-muted">{formatFileSize(attachment.size)}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="chat-meta">{metaLine(message)}</div>
          </div>
        ))}
      </div>

      <div className="support-reply">
        {ticket.status === 'closed' && (
          <p className="support-reply__hint">{t('conversation.reopenHint')}</p>
        )}
        <div className="support-reply__files">
          <SupportFilePicker
            files={files}
            onChange={setFiles}
            problem={fileProblem}
            onProblem={setFileProblem}
            disabled={reply.isPending}
            compact
          />
        </div>
        <div className="chat-input-row">
          <textarea
            ref={textareaRef}
            className="input chat-textarea support-reply__input"
            rows={2}
            placeholder={t('conversation.replyPlaceholder')}
            aria-label={t('conversation.replyPlaceholder')}
            value={draft}
            maxLength={5000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!draft.trim() || reply.isPending}
            onClick={send}
          >
            {t('conversation.send')}
          </button>
        </div>
      </div>
    </div>
  );
}
