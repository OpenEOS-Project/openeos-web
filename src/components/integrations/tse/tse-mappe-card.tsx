'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Icon } from '@openeos/ui';

import { SettingsSectionHead } from '@/app/[locale]/(dashboard)/settings/components/settings-section-head';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useCreateClosing, useDsfinvkClosings } from '@/hooks/use-dsfinvk';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useNachschau } from '@/hooks/use-tse';
import { Link } from '@/i18n/routing';
import { taxOfficeNotificationsApi, tseApi } from '@/lib/api-client';
import { businessDateOf, isValidRange, rangeIncludesToday, saveBlob } from '@/lib/dsfinvk';
import { durationParts, mappeFallbackFilename, nachschauPresets, type NachschauRange } from '@/lib/nachschau';
import { ApiException } from '@/types/api';
import type { NachschauNotification, NachschauOverview, NachschauTse } from '@/types/tse';

const reasonOf = (error: unknown) => (error instanceof ApiException ? (error.reason ?? error.code) : null);

function nachschauDocsUrl(locale: string): string {
  return locale === 'en'
    ? 'https://docs.openeos.de/en/kassen-nachschau#nachschau-mappe'
    : 'https://docs.openeos.de/kassen-nachschau#nachschau-mappe';
}

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mappe-fact${wide ? ' mappe-fact--wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Nachschau-Mappe ganz oben auf der Seite „Cloud-TSE“: eine Seite für die
 * Prüferin oder den Prüfer (auch auf dem Tablet) mit Kassen-ID, TSE,
 * Betriebsstätten, Mitteilungen an das Finanzamt, Betriebsart, Ausfällen,
 * Version und Ansprechpartner — und darunter der Download der Mappe (ZIP)
 * und der Verfahrensdokumentation (PDF). Nur wenn es eine TSE gibt oder
 * gab; sonst `TseMappeHint`.
 */
export function TseMappeCard({ organizationId }: { organizationId: string }) {
  const t = useTranslations('integrations.tse.mappe');
  const apiErrorMessage = useApiErrorMessage();
  const overview = useNachschau(organizationId);

  if (overview.isLoading) {
    return (
      <div className="app-card tse-loading" role="status" data-testid="tse-mappe">
        <span className="tse-spinner" aria-hidden="true" />
        {t('loading')}
      </div>
    );
  }
  if (overview.isError || !overview.data) {
    return (
      <div className="app-card" role="alert" data-testid="tse-mappe">
        <p className="tse-text">{apiErrorMessage(overview.error, t('loadFailed'))}</p>
      </div>
    );
  }
  return <MappeContent organizationId={organizationId} data={overview.data} />;
}

function MappeContent({ organizationId, data }: { organizationId: string; data: NachschauOverview }) {
  const t = useTranslations('integrations.tse.mappe');
  const locale = useLocale();
  const { formatDate, formatDateTime } = useLocaleFormat();
  const tse = data.tse.current;
  const others = data.tse.units.filter((u) => u !== tse && u.serialNumber !== tse?.serialNumber && u.activatedAt);
  const contactLine = [data.contact.email, data.contact.phone].filter(Boolean).join(' · ');
  const adminNames = data.contact.admins.map((a) => a.name || a.email).join(', ');

  return (
    <section className="app-card mappe" data-testid="tse-mappe" aria-labelledby="tse-mappe-title">
      <SettingsSectionHead
        icon="folder-open"
        title={t('title')}
        titleId="tse-mappe-title"
        description={t('description')}
        actions={<span className="tse-muted">{t('asOf', { time: formatDateTime(data.generatedAt) })}</span>}
      />

      <div className="mappe__register" data-testid="mappe-register">
        <span className="mappe__register-label">{t('registerId')}</span>
        <span className="mappe__register-id tse-mono">{data.register.clientId}</span>
        <span className="tse-muted">{t('registerIdHint')}</span>
      </div>

      <dl className="mappe-facts">
        <Fact label={t('tse')} wide>
          {tse ? <TseLine unit={tse} /> : t('tseNone')}
          {others.length > 0 && (
            <details className="mappe__more">
              <summary>{t('tseHistory', { count: others.length })}</summary>
              <ul className="mappe-list">
                {others.map((u) => (
                  <li key={u.serialNumber ?? u.activatedAt}>
                    <TseLine unit={u} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Fact>
        <Fact label={t('operatingMode')}>
          <span data-testid="mappe-mode">
            {data.operatingMode.events && <>{t('modeDefault')} </>}
            {modeLabel(t, data.operatingMode.mode)}
            {data.operatingMode.since && (
              <span className="tse-muted"> {t('operatingModeSince', { date: formatDate(data.operatingMode.since) })}</span>
            )}
          </span>
          {!!data.operatingMode.events?.length && (
            <details className="mappe__more" data-testid="mappe-mode-events">
              <summary>{t('modeEvents', { count: data.operatingMode.events.length })}</summary>
              <ul className="mappe-list">
                {data.operatingMode.events.map((e) => (
                  <li key={e.id}>
                    <span>{e.name}</span>
                    {e.startDate && <span className="tse-muted"> · {formatDate(e.startDate)}</span>}{' '}
                    <span>{modeLabel(t, e.mode)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.operatingMode.history.length > 0 && (
            <details className="mappe__more">
              <summary>{t('modeHistory')}</summary>
              <ul className="mappe-list">
                {[...data.operatingMode.history].reverse().map((h) => (
                  <li key={`${h.at}-${h.eventName ?? ''}`}>
                    <span>{formatDateTime(h.at)}</span>{' '}
                    <span>
                      {h.fromMode
                        ? t('modeChange', { from: modeLabel(t, h.fromMode), to: modeLabel(t, h.toMode) })
                        : modeLabel(t, h.toMode)}
                    </span>{' '}
                    {data.operatingMode.events && (
                      <span className="tse-muted">· {h.eventName ?? t('modeHistoryDefault')}</span>
                    )}{' '}
                    <span className="tse-muted">· {h.bySupport ? t('bySupport') : t('byOrganization')}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Fact>
        <Fact label={t('software')}>
          {t('softwareValue', {
            software: data.register.software,
            version: data.register.version,
            operator: data.register.operator,
          })}
        </Fact>
        <Fact label={t('contact')}>
          {contactLine && <span style={{ display: 'block' }}>{contactLine}</span>}
          {adminNames && <span className={contactLine ? 'tse-muted' : undefined}>{t('contactAdmins', { names: adminNames })}</span>}
          {!contactLine && !adminNames && <span className="tse-muted">{t('contactNone')}</span>}
        </Fact>
        <Fact label={t('outages')}>
          <OutageSummary data={data} />
        </Fact>
      </dl>

      <div className="mappe__section">
        <h3 className="mappe__h3">{t('establishments')}</h3>
        {data.establishments.length === 0 ? (
          <p className="tse-muted">{t('establishmentsEmpty')}</p>
        ) : (
          <ul className="mappe-rows" data-testid="mappe-establishments">
            {data.establishments.map((e) => (
              <li key={`${e.kind}-${e.address}`} className="mappe-row">
                <span className="mappe-row__main">
                  <b>{e.kind === 'organization' ? t('establishmentHome') : t('establishmentVenue')}</b>
                  {e.kind === 'venue' && e.name ? ` · ${e.name}` : ''}
                  <span className="mappe-row__sub">{e.address}</span>
                </span>
                <span className="mappe-row__side">
                  {e.from ? t('establishmentPeriod', { from: formatDate(e.from), to: formatDate(e.to) }) : '–'}
                  {e.events.length > 0 && (
                    <span className="mappe-row__sub">{e.events.map((ev) => ev.name).join(', ')}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mappe__section">
        <h3 className="mappe__h3">{t('notifications')}</h3>
        <p className="tse-muted">
          {data.taxOffice.mode === 'automatic' ? t('notificationsAutomatic') : t('notificationsManual')}{' '}
          <Link href="/legal" className="notice-link">
            {t('notificationsLink')}
          </Link>
        </p>
        {data.taxOffice.notifications.length === 0 ? (
          <p className="tse-muted">{t('notificationsEmpty')}</p>
        ) : (
          <ul className="mappe-rows" data-testid="mappe-notifications">
            {data.taxOffice.notifications.map((n) => (
              <NotificationRow key={n.id} organizationId={organizationId} notification={n} />
            ))}
          </ul>
        )}
      </div>

      {/* Neuer Vorschlag (andere Organisation): Zeitraum neu setzen. */}
      <MappeDownloads
        key={`${organizationId}-${data.defaultPeriod.from}-${data.defaultPeriod.to}`}
        organizationId={organizationId}
        data={data}
      />

      <a className="notice-link mappe__docs" href={nachschauDocsUrl(locale)} target="_blank" rel="noopener noreferrer">
        {t('docsLink')}
      </a>
    </section>
  );
}

function modeLabel(t: ReturnType<typeof useTranslations>, mode: string): string {
  return t.has(`mode.${mode}`) ? t(`mode.${mode}`) : mode;
}

function TseLine({ unit }: { unit: NachschauTse }) {
  const t = useTranslations('integrations.tse.mappe');
  const { formatDate } = useLocaleFormat();
  return (
    <span className="mappe-tse" data-testid="mappe-tse">
      <span className="mappe-tse__head">
        <b>
          {t('tseModel', {
            manufacturer: unit.manufacturer ?? t('tseManufacturerUnknown'),
            model: unit.model,
          })}
        </b>
        <span className={`badge ${unit.state === 'active' ? 'badge--success' : ''}`}>
          {t(`tseState.${unit.state}`)}
        </span>
      </span>
      <span className="mappe-tse__line">
        <span className="tse-muted">{t('tseSerial')}</span> <span className="tse-mono">{unit.serialNumber ?? '–'}</span>
      </span>
      <span className="mappe-tse__line">
        <span className="tse-muted">{t('tseCertification')}</span> <span className="tse-mono">{unit.certificationId ?? '–'}</span>
      </span>
      <span className="mappe-tse__line">
        {unit.deactivatedAt
          ? t('tseUntil', { from: formatDate(unit.activatedAt), to: formatDate(unit.deactivatedAt) })
          : t('tseSince', { date: formatDate(unit.activatedAt) })}
      </span>
    </span>
  );
}

function OutageSummary({ data }: { data: NachschauOverview }) {
  const t = useTranslations('integrations.tse.mappe');
  const { formatDateTime } = useLocaleFormat();
  const o = data.outages;
  if (o.total === 0) return <span data-testid="mappe-outages">{t('outagesNone')}</span>;
  const parts = durationParts(o.durationMinutes);
  const duration = parts.hours > 0 ? t('hours', parts) : t('minutes', { count: parts.minutes });
  const last = o.recent[0];
  return (
    <span data-testid="mappe-outages">
      {t('outagesSummary', { count: o.total, duration, failed: o.failedTransactions })}
      {o.open > 0 && <span className="mappe-warn"> {t('outagesOpen')}</span>}
      {last && (
        <span className="tse-muted" style={{ display: 'block' }}>
          {t('outagesLast', { date: formatDateTime(last.startedAt), reason: last.reason })}
        </span>
      )}
    </span>
  );
}

function NotificationRow({ organizationId, notification: n }: { organizationId: string; notification: NachschauNotification }) {
  const t = useTranslations('integrations.tse.mappe');
  const { formatDate } = useLocaleFormat();
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const file = await taxOfficeNotificationsApi.receipt(organizationId, n.id);
      saveBlob(file.blob, file.filename ?? `kassenmeldung-${n.transferTicket ?? n.id}.pdf`);
    } catch (error) {
      toast.error(apiErrorMessage(error, t('receiptFailed')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="mappe-row" data-testid={`mappe-notification-${n.status}`}>
      <span className="mappe-row__main">
        <b>{t.has(`notificationKind.${n.kind}`) ? t(`notificationKind.${n.kind}`) : n.kind}</b>
        <span className={`badge ${n.status === 'submitted' ? 'badge--success' : n.status === 'failed' ? 'badge--error' : ''}`}>
          {t.has(`notificationStatus.${n.status}`) ? t(`notificationStatus.${n.status}`) : n.status}
        </span>
        {n.testMode && <span className="badge badge--warning">{t('testSubmission')}</span>}
        <span className="mappe-row__sub">{n.establishmentAddress}</span>
      </span>
      <span className="mappe-row__side">
        {n.submittedAt
          ? t('submittedAt', { date: formatDate(n.submittedAt) })
          : n.dueAt
            ? t('dueAt', { date: formatDate(n.dueAt) })
            : '–'}
        {n.transferTicket && (
          <span className="mappe-row__sub">
            {t('transferTicket')} <span className="tse-mono">{n.transferTicket}</span>
          </span>
        )}
      </span>
      {n.receiptAvailable && (
        <button
          type="button"
          className="btn btn--secondary btn--sm mappe-row__action"
          onClick={() => void download()}
          disabled={busy}
          data-testid="mappe-receipt"
        >
          <Icon name="download" size={14} />
          {t('receipt')}
        </button>
      )}
    </li>
  );
}

function MappeDownloads({ organizationId, data }: { organizationId: string; data: NachschauOverview }) {
  const t = useTranslations('integrations.tse.mappe');
  const tn = useTranslations('integrations.tse.nachschau');
  const apiErrorMessage = useApiErrorMessage();
  const today = businessDateOf();
  const presets = nachschauPresets(data, today);
  const [range, setRange] = useState<NachschauRange>(() => ({
    from: data.defaultPeriod.from,
    to: data.defaultPeriod.to > today ? today : data.defaultPeriod.to,
  }));
  const [busy, setBusy] = useState<'mappe' | 'vd' | null>(null);
  const closings = useDsfinvkClosings(organizationId, { limit: 1 });
  const createClosing = useCreateClosing(organizationId);
  const rangeOk = isValidRange(range.from, range.to);

  const downloadMappe = async () => {
    if (!rangeOk) return;
    setBusy('mappe');
    try {
      // Wie beim DSFinV-K-Export: der laufende Tag steht erst nach einem
      // Abschluss im Export.
      if (rangeIncludesToday(range.from, range.to)) {
        const fresh = await closings.refetch();
        if ((fresh.data?.open.transactions ?? 0) > 0) {
          try {
            const created = await createClosing.mutateAsync();
            if (created.length > 0) {
              toast.success(tn('closedBeforeExport', { numbers: created.map((c) => c.zNr).join(', ') }));
            }
          } catch (error) {
            if (reasonOf(error) !== 'DSFINVK_NOTHING_TO_CLOSE') throw error;
          }
        }
      }
      const file = await tseApi.downloadMappe(organizationId, range);
      saveBlob(file.blob, file.filename ?? mappeFallbackFilename('mappe', range));
      toast.success(t('mappeDownloaded'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('downloadFailed')));
    } finally {
      setBusy(null);
    }
  };

  const downloadVd = async () => {
    setBusy('vd');
    try {
      const file = await tseApi.downloadVerfahrensdokumentation(organizationId);
      saveBlob(file.blob, file.filename ?? mappeFallbackFilename('vd'));
      toast.success(t('vdDownloaded'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('downloadFailed')));
    } finally {
      setBusy(null);
    }
  };

  const preset = (r: NachschauRange) => () => setRange(r);
  const same = (r: NachschauRange | null) => !!r && r.from === range.from && r.to === range.to;

  return (
    <div className="mappe__download" data-testid="mappe-download">
      <h3 className="mappe__h3">{t('downloadTitle')}</h3>
      <p className="tse-text">{t('downloadText')}</p>
      <div className="nachschau__range" role="group" aria-label={tn('range')}>
        <label className="auth-field">
          <span className="auth-field__label">{tn('from')}</span>
          <input
            type="date"
            className="input"
            value={range.from}
            max={today}
            onChange={(e) => setRange((r) => ({ from: e.target.value, to: e.target.value > r.to ? e.target.value : r.to }))}
            data-testid="mappe-from"
          />
        </label>
        <label className="auth-field">
          <span className="auth-field__label">{tn('to')}</span>
          <input
            type="date"
            className="input"
            value={range.to}
            min={range.from}
            max={today}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            data-testid="mappe-to"
          />
        </label>
        <div className="mappe__presets">
          <button type="button" className="btn btn--ghost btn--sm" onClick={preset(presets.year)} disabled={same(presets.year)}>
            {t('presetYear')}
          </button>
          {presets.sinceTse && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={preset(presets.sinceTse)}
              disabled={same(presets.sinceTse)}
            >
              {t('presetSinceTse')}
            </button>
          )}
        </div>
      </div>
      <p className="tse-muted" style={{ margin: 0 }}>{t('rangeHint')}</p>
      <div className="nachschau__actions">
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => void downloadMappe()}
          disabled={!rangeOk || busy !== null}
          data-testid="mappe-download-zip"
        >
          <Icon name="download" />
          {busy === 'mappe' ? t('downloading') : t('downloadMappe')}
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => void downloadVd()}
          disabled={busy !== null}
          data-testid="mappe-download-vd"
        >
          <Icon name="download" />
          {busy === 'vd' ? t('downloading') : t('downloadVd')}
        </button>
      </div>
      <p className="tse-muted" style={{ margin: 0 }}>{t('vdHint')}</p>
    </div>
  );
}

/**
 * Ohne (frühere) TSE: kurzer Hinweis statt der Mappe, dazu die
 * Verfahrensdokumentation als Vorlage.
 */
export function TseMappeHint({ organizationId }: { organizationId: string }) {
  const t = useTranslations('integrations.tse.mappe');
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const file = await tseApi.downloadVerfahrensdokumentation(organizationId);
      saveBlob(file.blob, file.filename ?? mappeFallbackFilename('vd'));
      toast.success(t('vdDownloaded'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('downloadFailed')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app-card mappe-hint" data-testid="tse-mappe-hint">
      <SettingsSectionHead icon="folder-open" title={t('noTse.title')} description={t('noTse.text')} />
      <div className="nachschau__actions">
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => void download()}
          disabled={busy}
          data-testid="mappe-download-vd"
        >
          <Icon name="download" />
          {busy ? t('downloading') : t('downloadVd')}
        </button>
      </div>
      <p className="tse-muted" style={{ margin: '10px 0 0' }}>{t('vdHint')}</p>
    </div>
  );
}
