'use client';

import { useTranslations } from 'next-intl';

import { ExternalLink } from 'lucide-react';

import { useLocaleFormat } from '@/hooks/use-locale-format';

import type { AdminSupportTickets } from '@/types/support';

import { TicketStatusBadge } from '../../../support/components/ticket-badges';

/**
 * Super admin with the ticket system: which request belongs to which
 * organization. Answering happens in Zammad (link if ZAMMAD_AGENT_URL is set).
 */
export function AdminSupportTicketsSection({ data }: { data: AdminSupportTickets }) {
  const t = useTranslations('admin.support.tickets');
  const { formatChatTimestamp } = useLocaleFormat();

  return (
    <section className="support-admin-section" data-testid="admin-support-tickets">
      <div>
        <h2>{t('title')}</h2>
        <p className="support-muted">{t('description')}</p>
      </div>
      {data.outbox.pending > 0 && (
        <div className="oe-banner oe-banner--warn" role="status">
          <div>{t('outboxPending', { count: data.outbox.pending })}</div>
        </div>
      )}
      {data.outbox.undelivered > 0 && (
        <div className="oe-banner oe-banner--warn" role="status">
          <div>{t('outboxUndelivered', { count: data.outbox.undelivered })}</div>
        </div>
      )}
      <div className="app-card support-admin-tickets">
        {data.tickets.length === 0 ? (
          <p className="support-muted" style={{ padding: 16 }}>
            {t('empty')}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{t('columns.ticket')}</th>
                <th>{t('columns.organization')}</th>
                <th>{t('columns.status')}</th>
                <th>{t('columns.updated')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{ticket.title}</div>
                    <div className="support-muted">
                      {ticket.number ? (
                        <span className="support-number">#{ticket.number}</span>
                      ) : null}
                      {ticket.number ? ' · ' : null}
                      {ticket.customerEmail}
                    </div>
                  </td>
                  <td>
                    {ticket.source === 'website' ? t('website') : (ticket.organizationName ?? '—')}
                  </td>
                  <td>
                    <TicketStatusBadge
                      status={ticket.status}
                      delivery={
                        ticket.deliveryStatus === 'delivered'
                          ? 'delivered'
                          : ticket.deliveryStatus === 'pending'
                            ? 'pending'
                            : 'mailed'
                      }
                    />
                  </td>
                  <td className="support-muted">{formatChatTimestamp(ticket.lastActivityAt)}</td>
                  <td>
                    {ticket.zammadUrl && (
                      <a
                        href={ticket.zammadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--ghost btn--sm"
                      >
                        <ExternalLink size={12} aria-hidden />
                        {t('openInZammad')}
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
