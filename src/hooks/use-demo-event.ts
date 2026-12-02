'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { demoEventApi } from '@/lib/api-client';
import { forgetDemoPins, rememberDemoPins } from '@/lib/demo-event';

import { eventKeys } from './use-events';
import { onboardingKeys } from './use-onboarding';
import { reportKeys } from './use-reports';

export const demoEventKeys = {
  all: ['demo-event'] as const,
  detail: (organizationId: string) => [...demoEventKeys.all, organizationId] as const,
};

/** Die Demo-Veranstaltung der Organisation oder null. */
export function useDemoEvent(organizationId: string) {
  return useQuery({
    queryKey: demoEventKeys.detail(organizationId),
    queryFn: async () => {
      const response = await demoEventApi.get(organizationId);
      return response.data ?? null;
    },
    enabled: !!organizationId,
    /* Ältere API ohne Endpunkt (404): dann eben keine Demo anbieten,
       statt einen Fehler zu zeigen. */
    retry: false,
  });
}

/** Alles, was an Veranstaltungen hängt, neu laden (Liste, aktiv, Quick-Start). */
function invalidateEventViews(queryClient: ReturnType<typeof useQueryClient>, organizationId: string) {
  queryClient.invalidateQueries({ queryKey: eventKeys.list(organizationId) });
  queryClient.invalidateQueries({ queryKey: eventKeys.active(organizationId) });
  queryClient.invalidateQueries({ queryKey: onboardingKeys.status(organizationId) });
  queryClient.invalidateQueries({ queryKey: demoEventKeys.detail(organizationId) });
  // Dashboard und Berichte: die Beispielbestellungen kommen bzw. gehen.
  queryClient.invalidateQueries({ queryKey: ['orders', organizationId] });
  queryClient.invalidateQueries({ queryKey: reportKeys.all });
}

export function useCreateDemoEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ organizationId }: { organizationId: string }) => {
      const response = await demoEventApi.create(organizationId);
      return response.data;
    },
    onSuccess: (result, { organizationId }) => {
      if (result.waiters.length > 0) {
        rememberDemoPins(
          result.event.id,
          result.waiters.map((w) => ({ name: w.name, shortName: w.shortName, pin: w.pin })),
        );
      }
      queryClient.setQueryData(demoEventKeys.detail(organizationId), result.event);
      invalidateEventViews(queryClient, organizationId);
    },
  });
}

export function useDeleteDemoEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ organizationId, eventId }: { organizationId: string; eventId: string }) => {
      await demoEventApi.delete(organizationId);
      return { organizationId, eventId };
    },
    onSuccess: ({ organizationId, eventId }) => {
      forgetDemoPins(eventId);
      queryClient.setQueryData(demoEventKeys.detail(organizationId), null);
      queryClient.removeQueries({ queryKey: eventKeys.detail(organizationId, eventId) });
      invalidateEventViews(queryClient, organizationId);
    },
  });
}
