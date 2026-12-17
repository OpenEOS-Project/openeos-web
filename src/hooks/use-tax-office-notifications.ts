'use client';

import { useLocale } from 'next-intl';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { taxOfficeNotificationsApi } from '@/lib/api-client';

export const taxOfficeNotificationsKey = (organizationId: string | undefined) =>
  ['tax-office-notifications', organizationId] as const;

/**
 * Kassenmeldung: Stand, Hinweise, Soll-Stand und Verlauf (Admins).
 * `poll: false` (Kaufdialog): kein regelmäßiges Auffrischen.
 */
export function useTaxOfficeNotifications(
  organizationId: string | undefined,
  options: { enabled?: boolean; poll?: boolean } = {}
) {
  const locale = useLocale();
  return useQuery({
    queryKey: [...taxOfficeNotificationsKey(organizationId), locale],
    queryFn: async () => (await taxOfficeNotificationsApi.overview(organizationId!, locale)).data,
    enabled: !!organizationId && options.enabled !== false,
    // Übermittlungen laufen im Hintergrund — Stand regelmäßig auffrischen.
    refetchInterval: options.poll === false ? false : 60_000,
  });
}

/**
 * Dashboard-Hinweis: wartet eine Mitteilung auf Angaben des Vereins?
 * Ältere API-Stände (404) oder Nicht-Admins (403) bleiben still.
 */
export function useKassenmeldungAttention(organizationId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...taxOfficeNotificationsKey(organizationId), 'attention'],
    queryFn: async () => (await taxOfficeNotificationsApi.attention(organizationId!)).data,
    enabled: !!organizationId && enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

function useInvalidate(organizationId: string | undefined) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: taxOfficeNotificationsKey(organizationId) });
}

export function useAcknowledgeNotices(organizationId: string | undefined) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: async (items: { id: string; version: string }[]) =>
      (await taxOfficeNotificationsApi.acknowledgeNotices(organizationId!, items)).data,
    onSuccess: () => void invalidate(),
  });
}

export function useSetLegalForm(organizationId: string | undefined) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: async (legalForm: string) =>
      (await taxOfficeNotificationsApi.setLegalForm(organizationId!, legalForm)).data,
    onSuccess: () => void invalidate(),
  });
}

export function useValidateNotifications(organizationId: string | undefined) {
  return useMutation({
    mutationFn: async () => (await taxOfficeNotificationsApi.validate(organizationId!)).data,
  });
}

export function useRetryNotification(organizationId: string | undefined) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: async (notificationId: string) =>
      (await taxOfficeNotificationsApi.retry(organizationId!, notificationId)).data,
    onSuccess: () => void invalidate(),
  });
}

export function useAdminTaxOfficeNotifications() {
  return useQuery({
    queryKey: ['admin', 'tax-office-notifications'],
    queryFn: async () => (await taxOfficeNotificationsApi.adminList()).data,
    refetchInterval: 60_000,
  });
}
