'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { ModalPanel } from '@/components/shared/modal-panel';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useIntlLocale } from '@/hooks/use-locale-format';
import { useUpdateEvent } from '@/hooks/use-events';
import { businessDayKey, isPermanentEvent } from '@/lib/business-day';
import { toIsoAtMidnight } from '@/lib/event-schedule';
import { parseDayKey, toDayKey } from '@/utils/calendar-date';
import type { Event } from '@/types/event';

/** „Dauerbetrieb“-Kennzeichen in Listen und in der Seitenleiste. */
export function PermanentBadge({ className }: { className?: string }) {
  const t = useTranslations('events.permanent');
  return (
    <span className={`badge badge--info${className ? ` ${className}` : ''}`} data-testid="permanent-badge">
      {t('badge')}
    </span>
  );
}

/** Zeitraum einer Veranstaltung für Listen: „seit 16.11.2026“ im Dauerbetrieb. */
export function usePermanentDateLabel(): (event: Pick<Event, 'isPermanent' | 'startDate' | 'endDate'>) => string | null {
  const t = useTranslations('events.permanent');
  const locale = useIntlLocale();
  return (event) => {
    if (!isPermanentEvent(event) || !event.startDate) return null;
    const format = (value: string) =>
      parseDayKey(toDayKey(value)).toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
    if (!event.endDate) return t('since', { date: format(event.startDate) });
    return t('ended', { start: format(event.startDate), end: format(event.endDate) });
  };
}

interface EndPermanentDialogProps {
  event: Event;
  organizationId: string;
  onClose: () => void;
}

/**
 * „Dauerbetrieb beenden“: setzt den letzten Geschäftstag (Standard heute).
 * Danach endet die Veranstaltung wie jede andere — mit Kulanz nach dem
 * letzten Geschäftstag; offene Tische lassen sich weiter abrechnen.
 */
export function EndPermanentDialog({ event, organizationId, onClose }: EndPermanentDialogProps) {
  const t = useTranslations('events.permanent');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const apiErrorMessage = useApiErrorMessage();
  const locale = useIntlLocale();
  const updateEvent = useUpdateEvent();
  const start = event.startDate ? toDayKey(event.startDate) : '';
  const today = businessDayKey(new Date(), event.phaseDetails?.dayStartHour);
  const [lastDay, setLastDay] = useState(start && today < start ? start : today);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await updateEvent.mutateAsync({ organizationId, id: event.id, data: { endDate: toIsoAtMidnight(lastDay) } });
      toast.success(t('end.success', { date: parseDayKey(lastDay).toLocaleDateString(locale) }));
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, tErrors('generic')));
    }
  };

  return (
    <div className="modal__overlay" onClick={onClose}>
      <ModalPanel titleId="end-permanent-title" className="modal__panel--sm">
        <div className="modal__head">
          <h2 id="end-permanent-title">{t('end.title')}</h2>
          <DialogCloseButton onClick={onClose} />
        </div>
        <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 14, color: 'var(--ink)', opacity: 0.75, margin: 0 }}>
            {t('end.description', { name: event.name, grace: event.phaseDetails?.graceHours ?? 6 })}
          </p>
          <label className="auth-field">
            <span>{t('end.lastDay')}</span>
            <input
              type="date"
              min={start || undefined}
              value={lastDay}
              onChange={(e) => setLastDay(e.target.value)}
              data-testid="end-permanent-date"
            />
          </label>
          {error && (
            <div role="alert" className="auth-field__error">
              {error}
            </div>
          )}
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={updateEvent.isPending}>
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={submit}
            disabled={!lastDay || updateEvent.isPending}
            data-testid="end-permanent-confirm"
          >
            {updateEvent.isPending ? tCommon('saving') : t('end.confirm')}
          </button>
        </div>
      </ModalPanel>
    </div>
  );
}

/** „Dauerbetrieb wieder öffnen“: das Ende entfernen. */
export function useReopenPermanent(organizationId: string): (event: Event) => Promise<void> {
  const t = useTranslations('events.permanent');
  const tErrors = useTranslations('errors');
  const apiErrorMessage = useApiErrorMessage();
  const updateEvent = useUpdateEvent();
  return async (event) => {
    try {
      await updateEvent.mutateAsync({ organizationId, id: event.id, data: { endDate: null } });
      toast.success(t('reopen.success'));
    } catch (err) {
      toast.error(apiErrorMessage(err, tErrors('generic')));
    }
  };
}
