'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useActiveEvent, useEvents } from '@/hooks/use-events';
import { deviceApi } from '@/lib/api-client';
import {
  resolveEventOperatingMode,
  resolveOperatingMode,
  widestOperatingMode,
  type OperatingModeView,
} from '@/lib/operating-mode';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Betriebsart, die gerade gilt (Verwaltung): die der laufenden
 * Veranstaltung, sonst die Vorgabe der Organisation.
 */
export function useOperatingMode(): OperatingModeView {
  const current = useAuthStore((state) => state.currentOrganization);
  const { data: activeEvent } = useActiveEvent(current?.organizationId ?? '');
  return resolveEventOperatingMode(current?.organization, activeEvent);
}

/**
 * Was in der Organisation insgesamt möglich ist (Vorgabe und alle
 * Veranstaltungen) — für Menüs und Einstellungen, die nicht an einer
 * Veranstaltung hängen. `upcomingOnly` lässt beendete weg.
 */
export function useWidestOperatingMode({ upcomingOnly = false } = {}): OperatingModeView & { isLoading: boolean } {
  const current = useAuthStore((state) => state.currentOrganization);
  const { data: events, isLoading } = useEvents(current?.organizationId ?? '');
  const organization = current?.organization;
  return useMemo(
    () => ({
      ...widestOperatingMode(organization, upcomingOnly ? events?.filter((e) => e.phase !== 'ended') : events),
      isLoading,
    }),
    [organization, events, upcomingOnly, isLoading],
  );
}

/**
 * Betriebsart einer bestimmten Veranstaltung. Ohne Veranstaltung („Alle“)
 * die freieste, damit Beträge einzelner Veranstaltungen nicht verschwinden.
 */
export function useEventOperatingMode(eventId: string | null | undefined): OperatingModeView {
  const current = useAuthStore((state) => state.currentOrganization);
  const { data: events } = useEvents(current?.organizationId ?? '');
  const organization = current?.organization;
  return useMemo(() => {
    if (!eventId) return widestOperatingMode(organization, events);
    return resolveEventOperatingMode(
      organization,
      events?.find((e) => e.id === eventId),
    );
  }, [organization, events, eventId]);
}

/**
 * Dasselbe für die Geräte (Kasse, Kundenanzeige): gleiche Abfrage wie die
 * Kassenseite (`['device-organization']`). Die API liefert dort die
 * Betriebsart der laufenden Veranstaltung und meldet jeden Wechsel mit
 * `organizationSettingsUpdated` — er kommt so ohne Neuladen an. Solange die
 * Antwort fehlt, ist Bargeld aus (lieber kurz kein Bar-Button als einer, den
 * die API ablehnt).
 */
export function useDeviceOperatingMode(): OperatingModeView {
  const { data } = useQuery({
    queryKey: ['device-organization'],
    queryFn: () => deviceApi.getOrganization(),
  });
  return resolveOperatingMode(data?.data);
}
