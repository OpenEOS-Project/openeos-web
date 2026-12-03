'use client';

import { useEffect, useState } from 'react';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { History, Plus, Rocket } from 'lucide-react';

import { EmergencySupportNotice } from '@/components/shared/emergency-support-notice';
import { ListError, ListLoading } from '@/components/shared/list-states';

import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useEmergencySupport, useSupportThread, useSupportTickets } from '@/hooks/use-support';

import { emergencyPhoneFor } from '@/lib/emergency-support';

import type { SupportTicketSummary } from '@/types/support';

import { LegacyChat } from './legacy-chat';
import { NewTicketForm } from './new-ticket-form';
import { TicketStatusBadge } from './ticket-badges';
import { TicketConversation } from './ticket-conversation';

type View =
  { kind: 'none' } | { kind: 'ticket'; id: string } | { kind: 'new' } | { kind: 'legacy' };

/** Keeps the open request in the address (?ticket=…) so it can be linked and reloaded. */
function writeViewToUrl(view: View) {
  const url = new URL(window.location.href);
  url.searchParams.delete('ticket');
  url.searchParams.delete('new');
  url.searchParams.delete('chat');
  if (view.kind === 'ticket') url.searchParams.set('ticket', view.id);
  if (view.kind === 'new') url.searchParams.set('new', '1');
  if (view.kind === 'legacy') url.searchParams.set('chat', 'legacy');
  window.history.replaceState(window.history.state, '', url);
}

/**
 * Support with the ticket system: every request of the organization (admins)
 * or of the user (members), open ones first and highlighted, with the full
 * public history and a reply box. Answers come from the support team in
 * Zammad; they also arrive by mail.
 */
export function SupportTickets({ organizationId }: { organizationId: string }) {
  const t = useTranslations('support');
  const tTickets = useTranslations('support.tickets');
  const { formatChatTimestamp } = useLocaleFormat();
  const searchParams = useSearchParams();
  const { data, isLoading, isError, refetch } = useSupportTickets(organizationId);
  const legacy = useSupportThread(organizationId, { poll: false });
  const emergency = emergencyPhoneFor(useEmergencySupport(organizationId).data);

  const [view, setView] = useState<View>(() => {
    const ticket = searchParams.get('ticket');
    if (ticket) return { kind: 'ticket', id: ticket };
    if (searchParams.get('new')) return { kind: 'new' };
    if (searchParams.get('chat') === 'legacy') return { kind: 'legacy' };
    return { kind: 'none' };
  });

  useEffect(() => {
    writeViewToUrl(view);
  }, [view]);

  const tickets = data?.tickets ?? [];
  const active = tickets.filter((ticket) => ticket.active);
  const done = tickets.filter((ticket) => !ticket.active);
  const hasDetail = view.kind !== 'none';

  const row = (ticket: SupportTicketSummary) => (
    <button
      key={ticket.id}
      type="button"
      className={`support-thread support-ticket${ticket.active ? 'support-ticket--active' : ''}${
        view.kind === 'ticket' && view.id === ticket.id ? 'support-thread--active' : ''
      }`}
      onClick={() => setView({ kind: 'ticket', id: ticket.id })}
      data-testid="ticket-row"
    >
      <div className="support-thread__row">
        <span className="support-thread__name">{ticket.title}</span>
        <TicketStatusBadge status={ticket.status} delivery={ticket.delivery} />
      </div>
      <span className="support-thread__meta">
        {ticket.number ? <span className="support-number">#{ticket.number}</span> : null}
        {ticket.number ? ' · ' : null}
        {tTickets('updated', { time: formatChatTimestamp(ticket.lastActivityAt) })}
        {data?.scope === 'organization' && ticket.createdByName && !ticket.own
          ? ` · ${tTickets('createdBy', { name: ticket.createdByName })}`
          : null}
      </span>
    </button>
  );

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
        <div className="app-page-head__actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setView({ kind: 'new' })}
          >
            <Plus size={14} aria-hidden />
            {tTickets('newRequest')}
          </button>
        </div>
      </div>

      {emergency && <EmergencySupportNotice info={emergency} />}

      {isLoading ? (
        <ListLoading />
      ) : isError || !data ? (
        <ListError onRetry={() => refetch()} />
      ) : (
        <div
          className={`support-layout support-tickets${hasDetail ? 'support-tickets--detail' : ''}`}
        >
          <div className="app-card support-threads support-ticket-list" data-testid="ticket-list">
            <p className="support-scope">
              {data.scope === 'organization' ? tTickets('scopeOrganization') : tTickets('scopeOwn')}
            </p>
            {tickets.length === 0 && !data.legacyChat ? (
              <div className="support-list-empty">
                <h3>{tTickets('empty.title')}</h3>
                <p>{tTickets('empty.description')}</p>
              </div>
            ) : null}
            {active.length > 0 && (
              <>
                <h3 className="support-section">
                  {tTickets('sections.open', { count: active.length })}
                </h3>
                {active.map(row)}
              </>
            )}
            {done.length > 0 && (
              <>
                <h3 className="support-section">
                  {tTickets('sections.done', { count: done.length })}
                </h3>
                {done.map(row)}
              </>
            )}
            {data.legacyChat && (
              <>
                <h3 className="support-section">{tTickets('sections.earlier')}</h3>
                <button
                  type="button"
                  className={`support-thread${view.kind === 'legacy' ? 'support-thread--active' : ''}`}
                  onClick={() => setView({ kind: 'legacy' })}
                >
                  <div className="support-thread__row">
                    <span className="support-thread__name">
                      <History
                        size={14}
                        aria-hidden
                        style={{ verticalAlign: '-2px', marginRight: 6 }}
                      />
                      {tTickets('legacyChat.title')}
                    </span>
                  </div>
                  <span className="support-thread__meta">
                    {tTickets('legacyChat.meta', { count: data.legacyChat.messageCount })}
                  </span>
                </button>
              </>
            )}
          </div>

          <div className="support-detail">
            {view.kind === 'ticket' ? (
              <TicketConversation
                key={view.id}
                organizationId={organizationId}
                ticketId={view.id}
                onBack={() => setView({ kind: 'none' })}
              />
            ) : view.kind === 'new' ? (
              <NewTicketForm
                organizationId={organizationId}
                onCreated={(ticket) => setView({ kind: 'ticket', id: ticket.id })}
                onCancel={() => setView({ kind: 'none' })}
              />
            ) : view.kind === 'legacy' ? (
              <LegacyChat
                messages={legacy.data?.messages ?? []}
                onBack={() => setView({ kind: 'none' })}
              />
            ) : (
              <div className="app-card chat-card support-placeholder">
                <div className="empty-state" style={{ margin: 'auto' }}>
                  <h3 className="empty-state__title">{tTickets('select.title')}</h3>
                  <p className="empty-state__sub">{tTickets('select.description')}</p>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setView({ kind: 'new' })}
                  >
                    <Plus size={14} aria-hidden />
                    {tTickets('newRequest')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
