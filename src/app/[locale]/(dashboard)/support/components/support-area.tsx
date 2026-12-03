'use client';

import { useTranslations } from 'next-intl';

import { ListEmpty, ListLoading } from '@/components/shared/list-states';

import { useSupportThread } from '@/hooks/use-support';

import { useAuthStore } from '@/stores/auth-store';

import { SupportChat } from './support-chat';
import { SupportTickets } from './support-tickets';

/**
 * With the ticket system (Zammad) the support area lists requests as
 * tickets; without it (self-hosted, not configured) it stays the chat.
 */
export function SupportArea({ ticketRef }: { ticketRef?: string } = {}) {
  const tCommon = useTranslations('common');
  const organizationId = useAuthStore((state) => state.currentOrganization?.organizationId) || '';
  const { data, isLoading } = useSupportThread(organizationId);

  if (!organizationId) {
    return (
      <ListEmpty
        title={tCommon('noOrganization.title')}
        description={tCommon('noOrganization.description')}
      />
    );
  }
  if (isLoading) return <ListLoading />;
  if (data?.ticketing)
    return <SupportTickets organizationId={organizationId} ticketRef={ticketRef} />;
  return <SupportChat />;
}
