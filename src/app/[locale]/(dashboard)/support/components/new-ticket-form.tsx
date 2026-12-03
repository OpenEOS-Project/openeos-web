'use client';

import { useState } from 'react';

import { useTranslations } from 'next-intl';

import { ArrowLeft } from 'lucide-react';

import { toast } from '@/components/shared/toast';

import { useCreateSupportTicket } from '@/hooks/use-support';

import { APP_VERSION } from '@/lib/version';

import { useAuthStore } from '@/stores/auth-store';

import type { SupportTicketSummary } from '@/types/support';

/** Page the user came from (same origin only) — context for the support team. */
function contextPageUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const referrer = document.referrer ? new URL(document.referrer) : null;
    if (
      referrer &&
      referrer.origin === window.location.origin &&
      !referrer.pathname.endsWith('/support')
    ) {
      return referrer.href.slice(0, 500);
    }
  } catch {
    // ignore malformed referrer
  }
  return window.location.href.slice(0, 500);
}

export function NewTicketForm({
  organizationId,
  onCreated,
  onCancel,
}: {
  organizationId: string;
  onCreated: (ticket: SupportTicketSummary) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('support.tickets.form');
  const tTickets = useTranslations('support.tickets');
  const tCommon = useTranslations('common');
  const email = useAuthStore((state) => state.user?.email);
  const create = useCreateSupportTicket(organizationId);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || create.isPending) return;
    try {
      const ticket = await create.mutateAsync({
        subject: subject.trim() || undefined,
        body: body.trim(),
        pageUrl: contextPageUrl(),
        appVersion: APP_VERSION,
      });
      toast.success(ticket.delivery === 'pending' ? t('queued') : t('sent'));
      onCreated(ticket);
    } catch {
      toast.error(tCommon('saveFailed'));
    }
  };

  return (
    <form className="app-card support-new" onSubmit={submit} data-testid="new-ticket-form">
      <div className="support-conversation__head">
        <button type="button" className="btn btn--ghost btn--sm support-back" onClick={onCancel}>
          <ArrowLeft size={14} aria-hidden />
          <span>{tTickets('back')}</span>
        </button>
        <div className="support-conversation__title">
          <h2>{t('title')}</h2>
        </div>
      </div>
      <div className="support-new__body">
        <label className="auth-field">
          <span>{t('subject')}</span>
          <input
            className="input"
            value={subject}
            maxLength={120}
            placeholder={t('subjectPlaceholder')}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <label className="auth-field">
          <span>{t('message')}</span>
          <textarea
            className="input support-new__message"
            value={body}
            rows={8}
            maxLength={5000}
            required
            placeholder={t('messagePlaceholder')}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <p className="support-muted support-new__hint">{t('hint', { email: email ?? '' })}</p>
        <div className="support-new__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            {t('cancel')}
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={!body.trim() || create.isPending}
          >
            {t('submit')}
          </button>
        </div>
      </div>
    </form>
  );
}
