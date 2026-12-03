'use client';

import { useTranslations } from 'next-intl';

import { Clock, Mail } from 'lucide-react';

import type { SupportTicketDelivery, SupportTicketStatus } from '@/types/support';

const STATUS_CLASS: Record<SupportTicketStatus, string> = {
  new: 'badge--info',
  open: 'badge--warning',
  pending: 'badge--neutral',
  closed: 'badge--success',
};

/** Status of a request, or the delivery state while it is not in the ticket system. */
export function TicketStatusBadge({
  status,
  delivery,
}: {
  status: SupportTicketStatus | null;
  delivery: SupportTicketDelivery;
}) {
  const t = useTranslations('support.tickets');
  if (delivery === 'pending') {
    return (
      <span className="badge badge--neutral support-badge" data-testid="ticket-delivery-pending">
        <Clock size={12} aria-hidden />
        {t('delivery.pending')}
      </span>
    );
  }
  if (delivery === 'mailed' || !status) {
    return (
      <span className="badge badge--neutral support-badge">
        <Mail size={12} aria-hidden />
        {t('delivery.mailed')}
      </span>
    );
  }
  return (
    <span
      className={`badge ${STATUS_CLASS[status]} support-badge`}
      data-testid={`ticket-status-${status}`}
    >
      {t(`status.${status}`)}
    </span>
  );
}
