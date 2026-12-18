'use client';

import type { ReactNode } from 'react';

import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';
import '@/styles/legal.css';
import { ExternalLink, Info, Landmark, TriangleAlert } from 'lucide-react';

import { DetailPageHead } from '@/components/shared/detail-page-head';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useElsterInfo } from '@/hooks/use-legal';
import { useLocaleFormat } from '@/hooks/use-locale-format';

import { shortSerial } from '@/lib/tse';

import { useAuthStore } from '@/stores/auth-store';

import type { ElsterEstablishment, ElsterInfo, ElsterTseUnit } from '@/types/legal';

import { CopyValue } from './copy-value';

const ELSTER_URL = 'https://www.elster.de/eportal/start';

/**
 * Angaben für die Mitteilung elektronischer Aufzeichnungssysteme an das
 * Finanzamt (§ 146a Abs. 4 AO, über ELSTER). Die Werte kommen fertig von
 * der API — hier wird nur angezeigt und kopiert.
 */
export function ElsterInfoView() {
  const t = useTranslations('legal.elster');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useLocaleFormat();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId);
  const { data, isLoading, error, refetch } = useElsterInfo(organizationId);

  const head = (
    <DetailPageHead
      backHref="/legal"
      backLabel={t('back')}
      icon={<Landmark />}
      title={t('title')}
      meta={t('subtitle')}
    />
  );

  if (isLoading || !organizationId) {
    return (
      <div className="legal-page">
        {head}
        <div className="app-card legal-card__text">{tCommon('loading')}</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="legal-page">
        {head}
        <div className="app-card">
          <p className="auth-form__error">{apiErrorMessage(error, t('loadFailed'))}</p>
          <button type="button" className="btn btn--ghost" onClick={() => void refetch()}>
            {tCommon('retry')}
          </button>
        </div>
      </div>
    );
  }

  const { software, register, location, taxNumber, vatId, tse } = data;
  const address = [location.street, [location.zip, location.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  const taxMissing = !taxNumber && !vatId;
  // Neue API (2026-11-30): Liste der fehlenden Angaben statt der alten Prüfung.
  const missing = data.missing;
  const details = data.taxNumberDetails;

  return (
    <div className="legal-page">
      {head}

      <section className="app-card legal-intro">
        <p>{t('intro')}</p>
        <p>{t('introDeadline')}</p>
        <p>
          <a href={ELSTER_URL} target="_blank" rel="noopener noreferrer">
            {t('elsterLink')}
            <ExternalLink aria-hidden="true" />
          </a>
        </p>
      </section>

      <p className="legal-hint" data-testid="elster-kassenmeldung-link">
        <Info aria-hidden="true" />
        <span>
          {t('kassenmeldungHint')} <Link href="/legal/kassenmeldung">{t('kassenmeldungLink')}</Link>
        </span>
      </p>

      {data.mandate && <MandateSection mandate={data.mandate} />}

      {missing && missing.length > 0 && (
        <div className="legal-warning" role="status" data-testid="elster-missing">
          <p className="legal-warning__title">
            <TriangleAlert aria-hidden="true" />
            {t('missingTitle')}
          </p>
          <ul className="legal-warning__text" style={{ margin: 0, paddingLeft: 18 }}>
            {missing.map((field) => (
              <li key={field}>
                {t.has(`missingItem.${field}`) ? t(`missingItem.${field}`) : field}
                {' – '}
                <Link href={MISSING_TAB[field] ?? '/settings?tab=org-tax'}>{t('fix')}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!missing && (!location.complete || taxMissing) && (
        <div className="legal-warning" role="status" data-testid="elster-incomplete">
          <p className="legal-warning__title">
            <TriangleAlert aria-hidden="true" />
            {t('incompleteTitle')}
          </p>
          <p className="legal-warning__text">{t('incompleteText')}</p>
          <p className="legal-warning__text legal-warning__links">
            {!location.complete && <Link href="/settings?tab=org-contact">{t('fixAddress')}</Link>}
            {taxMissing && <Link href="/settings?tab=org-tax">{t('fixTax')}</Link>}
          </p>
        </div>
      )}

      <section className="app-card" aria-labelledby="elster-system-title">
        <h2 id="elster-system-title" className="legal-card__title">
          {t('systemTitle')}
        </h2>
        <dl className="legal-facts">
          <Fact label={t('softwareName')}>
            <CopyValue value={software.name} />
          </Fact>
          <Fact label={t('manufacturer')}>
            <CopyValue value={software.manufacturer} />
          </Fact>
          <Fact label={t('softwareVersion')}>
            <CopyValue value={software.version} mono />
          </Fact>
          <Fact label={t('systemKind')}>
            <CopyValue value={register.kind} />
          </Fact>
          <Fact label={t('registerSerial')}>
            <CopyValue value={register.serialNumber} mono />
          </Fact>
        </dl>
      </section>

      <section className="app-card" aria-labelledby="elster-location-title">
        <h2 id="elster-location-title" className="legal-card__title">
          {t('locationTitle')}
        </h2>
        <dl className="legal-facts">
          <Fact label={t('locationName')}>
            <CopyValue value={location.name} />
          </Fact>
          <Fact label={t('locationAddress')}>
            <CopyValue value={address} />
          </Fact>
          <Fact label={t('taxNumber')}>
            <CopyValue value={taxNumber} mono />
          </Fact>
          {details?.stateName && (
            <Fact label={t('taxState')}>
              <CopyValue value={details.stateName} />
            </Fact>
          )}
          {details?.elster && (
            <Fact label={t('taxElster')}>
              <CopyValue value={details.elster} mono />
            </Fact>
          )}
          {details?.taxOffice && (
            <Fact label={t('taxOffice')}>
              <CopyValue value={details.taxOffice} mono />
            </Fact>
          )}
          {data.wIdNr && (
            <Fact label={t('wIdNr')}>
              <CopyValue value={data.wIdNr} mono />
            </Fact>
          )}
          {vatId && (
            <Fact label={t('vatId')}>
              <CopyValue value={vatId} mono />
            </Fact>
          )}
        </dl>
      </section>

      {data.establishments && data.establishments.length > 0 && (
        <section
          className="app-card"
          aria-labelledby="elster-establishments-title"
          data-testid="elster-establishments"
        >
          <h2 id="elster-establishments-title" className="legal-card__title">
            {t('establishmentsTitle')}
          </h2>
          <p className="legal-card__text">{t('establishmentsText')}</p>
          <div className="legal-tse-list">
            {data.establishments.map((group) => (
              <EstablishmentCard key={group.key} group={group} formatDate={formatDate} />
            ))}
          </div>
        </section>
      )}

      <section className="app-card" aria-labelledby="elster-tse-title" data-testid="elster-tse">
        <h2 id="elster-tse-title" className="legal-card__title">
          {t('tseTitle')}
        </h2>
        {tse.length === 0 ? (
          <p className="legal-hint">
            <Info aria-hidden="true" />
            <span>{t('noTse')}</span>
          </p>
        ) : (
          <>
            <p className="legal-card__text">{t('tseText')}</p>
            <div className="legal-tse-list">
              {tse.map((unit, index) => (
                <TseCard
                  key={`${unit.clientId}-${unit.serialNumber ?? index}`}
                  unit={unit}
                  formatDate={formatDate}
                />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const MISSING_TAB: Record<string, string> = {
  street: '/settings?tab=org-contact',
  zip: '/settings?tab=org-contact',
  city: '/settings?tab=org-contact',
  legalName: '/settings?tab=org-tax',
  taxNumber: '/settings?tab=org-tax',
  taxState: '/settings?tab=org-tax',
  transmissionMandate: '/settings?tab=org-tax',
};

function MandateSection({ mandate }: { mandate: NonNullable<ElsterInfo['mandate']> }) {
  const t = useTranslations('legal.elster');
  const tone =
    mandate.status === 'granted'
      ? 'badge--success'
      : mandate.status === 'revoked'
        ? 'badge--warning'
        : 'badge--neutral';
  const tStatus = useTranslations('settings.organizationTax.mandate.status');
  return (
    <section
      className="app-card"
      aria-labelledby="elster-mandate-title"
      data-testid="elster-mandate"
    >
      <h2 id="elster-mandate-title" className="legal-card__title">
        {t('mandateTitle')} <span className={`badge ${tone}`}>{tStatus(mandate.status)}</span>
      </h2>
      <p className="legal-card__text">
        {mandate.automatic === false ? t('mandate.manual') : t(`mandate.${mandate.status}`)}
      </p>
      <p className="legal-card__text">
        <Link href="/settings?tab=org-tax">{t('mandateSettings')}</Link>
      </p>
    </section>
  );
}

function EstablishmentCard({
  group,
  formatDate,
}: {
  group: ElsterEstablishment;
  formatDate: (d: string | null) => string;
}) {
  const t = useTranslations('legal.elster');
  const address = [group.street, [group.zip, group.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return (
    <article className="legal-tse" data-testid={`elster-establishment-${group.kind}`}>
      <div className="legal-tse__head">
        <span className="legal-tse__kind">{group.name || '–'}</span>
        <span className="badge badge--neutral">
          {t(group.kind === 'organization' ? 'establishmentHome' : 'establishmentVenue')}
        </span>
      </div>
      <dl className="legal-facts">
        <Fact label={t('locationName')}>
          <CopyValue value={group.name || null} />
        </Fact>
        <Fact label={t('locationAddress')}>
          <CopyValue value={address || null} />
        </Fact>
        <Fact label={t('establishmentEvents')}>
          {group.events.length === 0 ? (
            t('noEvents')
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {group.events.map((event) => (
                <li key={event.id}>
                  {event.name}
                  {event.startDate ? ` · ${formatDate(event.startDate)}` : ''}
                  {event.endDate && event.endDate !== event.startDate
                    ? ` – ${formatDate(event.endDate)}`
                    : ''}
                </li>
              ))}
            </ul>
          )}
        </Fact>
        {group.tseSerialNumbers.length > 0 && (
          <Fact label={t('establishmentTse')}>
            <span className="tse-mono" title={group.tseSerialNumbers.join(', ')}>
              {group.tseSerialNumbers.map((serial) => shortSerial(serial)).join(', ')}
            </span>
          </Fact>
        )}
      </dl>
    </article>
  );
}

function TseCard({
  unit,
  formatDate,
}: {
  unit: ElsterTseUnit;
  formatDate: (d: string | null) => string;
}) {
  const t = useTranslations('legal.elster');
  const tone =
    unit.state === 'active'
      ? 'badge--success'
      : unit.state === 'failed'
        ? 'badge--error'
        : 'badge--neutral';
  return (
    <article className="legal-tse">
      <div className="legal-tse__head">
        <span className="legal-tse__kind">{unit.kind}</span>
        <span className={`badge ${tone}`}>{t(`tseState.${unit.state}`)}</span>
      </div>
      <dl className="legal-facts">
        <Fact label={t('tseSerial')}>
          <CopyValue value={unit.serialNumber} mono />
        </Fact>
        <Fact label={t('tseCertification')}>
          <CopyValue value={unit.certificationId} mono />
        </Fact>
        <Fact label={t('tseCertificateUntil')}>
          <CopyValue
            value={unit.certificateExpiresAt ? formatDate(unit.certificateExpiresAt) : null}
          />
        </Fact>
        <Fact label={t('tseKind')}>
          <CopyValue value={unit.kind} />
        </Fact>
        <Fact label={t('tseActivated')}>
          <CopyValue value={unit.activatedAt ? formatDate(unit.activatedAt) : null} />
        </Fact>
        <Fact label={t('tseDeactivated')}>
          <CopyValue value={unit.deactivatedAt ? formatDate(unit.deactivatedAt) : null} />
        </Fact>
      </dl>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="legal-facts__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
