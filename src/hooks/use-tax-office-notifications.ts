'use client';

import { useLocale } from 'next-intl';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { taxOfficeNotificationsApi } from '@/lib/api-client';

export const taxOfficeNotificationsKey = (organizationId: string | undefined) =>
  ['tax-office-notifications', organizationId] as const;

/** Kassenmeldung: Stand, Hinweise, Soll-Stand und Verlauf (Admins). */
export function useTaxOfficeNotifications(organizationId: string | undefined) {
  const locale = useLocale();
  return useQuery({
    queryKey: [...taxOfficeNotificationsKey(organizationId), locale],
    queryFn: async () => (await taxOfficeNotificationsApi.overview(organizationId!, locale)).data,
    enabled: !!organizationId,
    // Übermittlungen laufen im Hintergrund — Stand regelmäßig auffrischen.
    refetchInterval: 60_000,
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
