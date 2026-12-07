'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { adminApi, deviceApi, supportApi } from '@/lib/api-client';
import type { CreateSupportTicketInput } from '@/types/support';

const POLL_INTERVAL = 5000;
/** Ticket list: the API caches Zammad states for 30 s anyway. */
const TICKET_LIST_POLL = 30_000;
/** Open conversation: replies should show up reasonably soon. */
const TICKET_DETAIL_POLL = 15_000;

const keys = {
  org: (organizationId: string | undefined) => ['organizations', organizationId, 'support'] as const,
  emergency: (organizationId: string | undefined) => ['organizations', organizationId, 'support', 'emergency'] as const,
  adminThreads: () => ['admin', 'support', 'threads'] as const,
  adminMessages: (organizationId: string | undefined) => ['admin', 'support', organizationId, 'messages'] as const,
  adminTickets: () => ['admin', 'support', 'tickets'] as const,
  tickets: (organizationId: string | undefined) => ['organizations', organizationId, 'support', 'tickets'] as const,
  ticket: (organizationId: string | undefined, ticketId: string | undefined) =>
    ['organizations', organizationId, 'support', 'tickets', ticketId] as const,
};

/**
 * Organization member view: own support thread with OpenEOS. With the
 * ticket system (`ticketing`) the chat is read-only history and is not
 * polled.
 */
export function useSupportThread(organizationId: string | undefined, options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: keys.org(organizationId),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      const response = await supportApi.get(organizationId);
      return response.data;
    },
    enabled: !!organizationId,
    refetchInterval: (query) => (options.poll === false || query.state.data?.ticketing ? false : POLL_INTERVAL),
  });
}

/** Support requests (tickets) of the organization. */
export function useSupportTickets(organizationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: keys.tickets(organizationId),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      return (await supportApi.tickets(organizationId)).data;
    },
    enabled: !!organizationId && enabled,
    refetchInterval: TICKET_LIST_POLL,
  });
}

export function useSupportTicket(organizationId: string | undefined, ticketId: string | undefined) {
  return useQuery({
    queryKey: keys.ticket(organizationId, ticketId),
    queryFn: async () => {
      if (!organizationId || !ticketId) throw new Error('Ticket required');
      return (await supportApi.ticket(organizationId, ticketId)).data;
    },
    enabled: !!organizationId && !!ticketId,
    refetchInterval: TICKET_DETAIL_POLL,
  });
}

export function useCreateSupportTicket(organizationId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateSupportTicketInput) => {
      if (!organizationId) throw new Error('Organization ID required');
      return (await supportApi.createTicket(organizationId, input)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.tickets(organizationId) });
    },
  });
}

export function useReplySupportTicket(organizationId: string | undefined, ticketId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => {
      if (!organizationId || !ticketId) throw new Error('Ticket required');
      return (await supportApi.replyToTicket(organizationId, ticketId, body)).data;
    },
    onSuccess: (detail) => {
      queryClient.setQueryData(keys.ticket(organizationId, ticketId), detail);
      queryClient.invalidateQueries({ queryKey: keys.tickets(organizationId) });
    },
  });
}

/** Super admin: ticket mapping (answering happens in Zammad). */
export function useAdminSupportTickets(enabled = true) {
  return useQuery({
    queryKey: keys.adminTickets(),
    queryFn: async () => (await adminApi.getSupportTickets()).data,
    enabled,
    refetchInterval: TICKET_LIST_POLL,
    retry: false,
  });
}

/**
 * Notfall-Support (AGB 18.2). Ändert sich selten (Kauf, Ende einer
 * Veranstaltung) — einmal je Viertelstunde reicht. Fehler blenden den
 * Hinweis aus statt zu stören.
 */
export function useEmergencySupport(organizationId: string | undefined) {
  return useQuery({
    queryKey: keys.emergency(organizationId),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      const response = await supportApi.emergency(organizationId);
      return response.data;
    },
    enabled: !!organizationId,
    staleTime: 5 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: false,
  });
}

/** Wie `useEmergencySupport`, für die Kasse (Geräte-Token). */
export function useDeviceEmergencySupport(enabled: boolean) {
  return useQuery({
    queryKey: ['device', 'support', 'emergency'] as const,
    queryFn: async () => (await deviceApi.getEmergencySupport()).data,
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: false,
  });
}

export function useSendSupportMessage(organizationId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: string) => {
      if (!organizationId) throw new Error('Organization ID required');
      return supportApi.sendMessage(organizationId, body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.org(organizationId) });
    },
  });
}

/** Super-Admin view: all organization threads, sorted by the API. */
export function useAdminSupportThreads() {
  return useQuery({
    queryKey: keys.adminThreads(),
    queryFn: async () => {
      const response = await adminApi.getSupportThreads();
      return response.data;
    },
    refetchInterval: POLL_INTERVAL,
  });
}

export function useAdminSupportMessages(organizationId: string | undefined) {
  return useQuery({
    queryKey: keys.adminMessages(organizationId),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      const response = await adminApi.getSupportMessages(organizationId);
      return response.data;
    },
    enabled: !!organizationId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useAdminSendSupportMessage(organizationId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: string) => {
      if (!organizationId) throw new Error('Organization ID required');
      return adminApi.sendSupportMessage(organizationId, body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.adminMessages(organizationId) });
      queryClient.invalidateQueries({ queryKey: keys.adminThreads() });
    },
  });
}
