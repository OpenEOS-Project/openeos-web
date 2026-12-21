'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Banner, Icon } from '@openeos/ui';

import { useDeployment } from '@/components/providers/setup-provider';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import {
  operatingModeDocsUrl,
  operatingModeOptions,
  resolveOperatingMode,
  withOperatingMode,
  type OperatingMode,
  type OperatingModeOrg,
} from '@/lib/operating-mode';
import type { EventOperatingModeState } from '@/types/event';

interface EventModeFieldProps {
  organization: OperatingModeOrg | null | undefined;
  value: OperatingMode;
  onChange: (mode: OperatingMode) => void;
  isAdmin: boolean;
  /** Woher die Vorauswahl beim Anlegen kommt; `null` = selbst gewählt oder Bearbeiten. */
  inheritedFrom?: 'organization' | 'template' | null;
  /** Stand der API beim Bearbeiten (Sperre, Verlauf). */
  state?: EventOperatingModeState | null;
  /** Beim Bearbeiten, solange Sperre und Verlauf noch nicht da sind. */
  loading?: boolean;
}

/**
 * Betriebsart der Veranstaltung im Dialog: drei Karten wie in den
 * Einstellungen (dort die Vorgabe für neue Veranstaltungen). Wählen dürfen
 * nur Admins; nach der ersten echten Bestellung und nach dem Ende ist sie
 * fest (die API prüft dasselbe).
 */
export function EventModeField({
  organization,
  value,
  onChange,
  isAdmin,
  inheritedFrom = null,
  state = null,
  loading = false,
}: EventModeFieldProps) {
  const t = useTranslations('events.form.mode');
  const tMode = useTranslations('operatingMode');
  const locale = useLocale();
  const { formatDateTime } = useLocaleFormat();
  const selfHosted = useDeployment().mode === 'selfhosted';
  const name = useId();

  const view = resolveOperatingMode(withOperatingMode(organization, value));
  const options = operatingModeOptions(organization, state?.options);
  const locked = state?.lockedReason ?? null;
  const history = state?.history ?? [];
  const cashBlocked = view.cashBlockedWithoutTse && !organization?.cashWithoutTseByOperator;

  return (
    <fieldset
      className="mode-cards mode-cards--stack"
      disabled={!isAdmin || !!locked || loading}
      data-testid="event-mode"
    >
      <legend className="auth-field__label">{t('label')}</legend>
      {options.map((option) => (
        <label
          key={option.mode}
          className={['mode-card', value === option.mode ? 'is-checked' : '', !option.available ? 'is-unavailable' : '']
            .filter(Boolean)
            .join(' ')}
          data-testid={`event-mode-${option.mode}`}
        >
          <input
            type="radio"
            name={name}
            value={option.mode}
            checked={value === option.mode}
            disabled={!option.available && value !== option.mode}
            onChange={() => onChange(option.mode)}
          />
          <span className="mode-card__body">
            <b className="mode-card__name">{tMode(`names.${option.mode}`)}</b>
            <span className="mode-card__text mode-card__text--muted">{tMode(`descriptions.${option.mode}`)}</span>
          </span>
        </label>
      ))}

      {cashBlocked && (
        <Banner tone="info" icon={<Icon name="info" />}>
          <span data-testid="event-mode-cash-blocked">{t(selfHosted ? 'cashBlockedSelfHosted' : 'cashBlocked')}</span>
        </Banner>
      )}

      <span className="auth-field__hint" data-testid="event-mode-hint">
        {locked
          ? t(`locked.${locked}`)
          : !isAdmin
            ? t('adminOnly')
            : inheritedFrom
              ? t(`inherited.${inheritedFrom}`)
              : t('hint')}{' '}
        <a href={operatingModeDocsUrl(locale)} target="_blank" rel="noopener noreferrer" className="notice-link">
          {tMode('section.docsLink')}
        </a>
      </span>

      {history.length > 0 && (
        <details className="mode-history" data-testid="event-mode-history">
          <summary>{tMode('history.title')}</summary>
          <ul>
            {history.map((entry) => (
              <li key={entry.id}>
                <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                <span>
                  {entry.fromMode
                    ? tMode('history.entry', { from: tMode(`names.${entry.fromMode}`), to: tMode(`names.${entry.toMode}`) })
                    : t('historyCreated', { mode: tMode(`names.${entry.toMode}`) })}
                  {entry.changedByName ? ` · ${entry.changedByName}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </fieldset>
  );
}
