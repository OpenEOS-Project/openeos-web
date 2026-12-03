'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import type { Event } from '@/types/event';
import { addDays, todayKey } from '@/utils/calendar-date';
import {
  businessDayKey,
  businessRangeKeys,
  formatDayStartHour,
  isPermanentEvent,
  normalizeDayStartHour,
} from '@/lib/business-day';

export type TimeRange = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';

export interface ReportsFilter {
  eventId: string;
  timeRange: TimeRange;
  startDate: string;
  endDate: string;
  /**
   * Dauerbetrieb: reine Daten als Geschäftstage (Tageswechsel des Servers)
   * statt Kalendertage — „Heute“ reicht dann von 6 bis 6 Uhr.
   */
  businessDays?: boolean;
}

/**
 * Den Filter auf einen Schnellbereich setzen. Im Dauerbetrieb gelten
 * Geschäftstage (`businessDays`, reine Daten, der Server rechnet den
 * Tageswechsel um); sonst Kalendertage wie bisher. `custom` bleibt stehen.
 */
export function withTimeRange(
  filter: ReportsFilter,
  range: TimeRange,
  event: Pick<Event, 'isPermanent'> | null | undefined,
  dayStartHour?: number,
  now: Date = new Date(),
): ReportsFilter {
  if (isPermanentEvent(event)) {
    if (range === 'all') return { ...filter, timeRange: 'all', startDate: '', endDate: '', businessDays: true };
    if (range === 'custom') {
      return {
        ...filter,
        timeRange: 'custom',
        startDate: filter.startDate.split('T')[0],
        endDate: filter.endDate.split('T')[0],
        businessDays: true,
      };
    }
    const { start, end } = businessRangeKeys(range, businessDayKey(now, normalizeDayStartHour(dayStartHour)));
    return { ...filter, timeRange: range, startDate: start, endDate: end, businessDays: true };
  }

  // Lokale Kalendertage — toISOString() lieferte zwischen Mitternacht und
  // 2 Uhr (Sommerzeit) noch den Vortag.
  const todayStr = todayKey(now);
  const base = { ...filter, businessDays: false };
  if (range === 'today') return { ...base, timeRange: 'today', startDate: todayStr, endDate: `${todayStr}T23:59:59` };
  if (range === 'yesterday') {
    const yesterdayStr = addDays(todayStr, -1);
    return { ...base, timeRange: 'yesterday', startDate: yesterdayStr, endDate: `${yesterdayStr}T23:59:59` };
  }
  if (range === 'week' || range === 'month') {
    const { start } = businessRangeKeys(range, todayStr);
    return { ...base, timeRange: range, startDate: start, endDate: `${todayStr}T23:59:59` };
  }
  if (range === 'all') return { ...base, timeRange: 'all', startDate: '', endDate: '' };
  const end = filter.endDate.split('T')[0];
  return { ...base, timeRange: 'custom', endDate: end ? `${end}T23:59:59` : '' };
}

interface ReportsFilterBarProps {
  filter: ReportsFilter;
  events: Event[];
  eventsLoading: boolean;
  onChange: (filter: ReportsFilter) => void;
  actions?: ReactNode;
  /** Tageswechsel der Geschäftstage (Dauerbetrieb), vom Server. */
  dayStartHour?: number;
}

export function ReportsFilterBar({ filter, events, eventsLoading, onChange, actions, dayStartHour }: ReportsFilterBarProps) {
  const t = useTranslations('reports');
  const selectedEvent = events.find((event) => event.id === filter.eventId);
  const permanent = isPermanentEvent(selectedEvent);
  const hour = normalizeDayStartHour(selectedEvent?.phaseDetails?.dayStartHour ?? dayStartHour);

  const setTimeRange = (range: TimeRange) => {
    if (permanent || range === 'week' || range === 'month') {
      onChange(withTimeRange(filter, range, selectedEvent, hour));
      return;
    }
    // Lokale Kalendertage — toISOString() lieferte zwischen Mitternacht und
    // 2 Uhr (Sommerzeit) noch den Vortag.
    const todayStr = todayKey();
    const yesterdayStr = addDays(todayStr, -1);

    if (range === 'today') {
      onChange({
        ...filter,
        timeRange: 'today',
        startDate: todayStr,
        endDate: `${todayStr}T23:59:59`,
      });
    } else if (range === 'yesterday') {
      onChange({
        ...filter,
        timeRange: 'yesterday',
        startDate: yesterdayStr,
        endDate: `${yesterdayStr}T23:59:59`,
      });
    } else if (range === 'all') {
      onChange({
        ...filter,
        timeRange: 'all',
        startDate: '',
        endDate: '',
      });
    }
  };

  /* Anderes Ereignis: der gewählte Bereich gilt weiter, aber in der Lesart
     des neuen (Geschäftstage im Dauerbetrieb, sonst Kalendertage). */
  const handleEventChange = (eventId: string) => {
    const next = events.find((event) => event.id === eventId);
    const nextHour = normalizeDayStartHour(next?.phaseDetails?.dayStartHour ?? dayStartHour);
    onChange(withTimeRange({ ...filter, eventId }, filter.timeRange, next, nextHour));
  };

  const handleDateChange = (field: 'startDate' | 'endDate', value: string) => {
    const updated = { ...filter, timeRange: 'custom' as TimeRange };
    if (permanent) {
      // Geschäftstage: reine Daten, der Server setzt den Tageswechsel.
      onChange({ ...updated, [field]: value, businessDays: true });
      return;
    }
    if (field === 'endDate' && value) {
      updated.endDate = `${value}T23:59:59`;
    } else {
      updated[field] = value;
    }
    onChange(updated);
  };

  const getEndDateValue = () => {
    if (!filter.endDate) return '';
    return filter.endDate.split('T')[0];
  };

  const quickRanges: { key: TimeRange; label: string }[] = permanent
    ? [
        { key: 'today', label: t('filter.today') },
        { key: 'yesterday', label: t('filter.yesterday') },
        { key: 'week', label: t('filter.week') },
        { key: 'month', label: t('filter.month') },
        { key: 'all', label: t('filter.all') },
      ]
    : [
        { key: 'today', label: t('filter.today') },
        { key: 'yesterday', label: t('filter.yesterday') },
        { key: 'all', label: t('filter.all') },
      ];

  return (
    <div className="app-card" style={{ padding: '16px 20px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
        {/* Event filter */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('filter.event')}
          </label>
          <select
            className="select"
            style={{ minWidth: 200, padding: '7px 10px', fontSize: 13 }}
            value={filter.eventId}
            onChange={(e) => handleEventChange(e.target.value)}
            disabled={eventsLoading}
          >
            <option value="">{t('filter.allEvents')}</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
                {event.status === 'active' ? ` (${t('filter.active')})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Quick range buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('filter.timeRange')}
          </label>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }} data-testid="reports-quick-ranges">
            {quickRanges.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={filter.timeRange === key ? 'btn btn--primary' : 'btn btn--ghost'}
                style={{ fontSize: 13, padding: '7px 12px' }}
                onClick={() => setTimeRange(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {permanent && (
            <span style={{ fontSize: 12, color: 'var(--mute)' }} data-testid="reports-business-days">
              {t('filter.businessDays', { time: formatDayStartHour(hour) })}
            </span>
          )}
        </div>

        {/* Custom date range */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('filter.from')}
          </label>
          <input
            type="date"
            className="input"
            style={{ padding: '7px 10px', fontSize: 13 }}
            value={filter.startDate.split('T')[0]}
            onChange={(e) => handleDateChange('startDate', e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('filter.to')}
          </label>
          <input
            type="date"
            className="input"
            style={{ padding: '7px 10px', fontSize: 13 }}
            value={getEndDateValue()}
            onChange={(e) => handleDateChange('endDate', e.target.value)}
          />
        </div>

        {actions ? <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'flex-end' }}>{actions}</div> : null}
      </div>
    </div>
  );
}
