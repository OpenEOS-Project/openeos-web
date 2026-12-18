'use client';

import { type ReactNode, useState } from 'react';

import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';
import '@/styles/legal.css';
import {
  CircleCheck,
  CircleDashed,
  Download,
  ExternalLink,
  FileSearch,
  Info,
  RotateCw,
  Send,
  TriangleAlert,
} from 'lucide-react';

import { useDeployment } from '@/components/providers/setup-provider';
import { DetailPageHead } from '@/components/shared/detail-page-head';
import { toast } from '@/components/shared/toast';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import {
  useAcknowledgeNotices,
  useRetryNotification,
  useSetLegalForm,
  useTaxOfficeNotifications,
  useValidateNotifications,
} from '@/hooks/use-tax-office-notifications';

import { taxOfficeNotificationsApi } from '@/lib/api-client';
import { saveBlob } from '@/lib/dsfinvk';
import { shortSerial } from '@/lib/tse';

import { useAuthStore } from '@/stores/auth-store';

import {
  LEGAL_FORMS,
  type NotificationIssue,
  type PlannedNotification,
  type ProviderNotice,
  type TaxOfficeNotificationEntry,
  type TaxOfficeNotificationsOverview,
  type ValidationResult,
} from '@/types/tax-office-notifications';

import { TaxNotificationMandateBlock } from '../../settings/components/tax-notification-mandate-block';
import { CopyValue } from './copy-value';
import { NoticeMarkdown } from './notice-markdown';

const ELSTER_FORM_URL =
  'https://www.elster.de/eportal/formulare-leistungen/alleformulare/aufzeichnung146a';

const MISSING_LINK: Record<string, string> = {
  street: '/settings?tab=org-contact',
  zip: '/settings?tab=org-contact',
  city: '/settings?tab=org-contact',
  legalName: '/settings?tab=org-tax',
  taxNumber: '/settings?tab=org-tax',
  taxState: '/settings?tab=org-tax',
};

/**
 * Kassenmeldung (§ 146a Abs. 4 AO): Voraussetzungen, Vorschau der
 * Angaben je Betriebsstätte und Verlauf der Übermittlungen mit
 * Transferticket und Übertragungsprotokoll. Ohne Plugin: Anleitung zum
 * selbst Melden.
 */
export function KassenmeldungView() {
  const t = useTranslations('legal.kassenmeldung');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId);
  const { data, isLoading, error, refetch } = useTaxOfficeNotifications(organizationId);

  const head = (
    <DetailPageHead
      backHref="/legal"
      backLabel={t('back')}
      icon={<Send />}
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

  const automatic = data.mode === 'automatic';
  return (
    <div className="legal-page" data-testid="kassenmeldung-page">
      {head}
      <ModeCard data={data} />
      {automatic && <Requirements data={data} organizationId={organizationId} />}
      <PlannedSection data={data} organizationId={organizationId} />
      {automatic && <HistorySection data={data} organizationId={organizationId} />}
    </div>
  );
}

function ModeCard({ data }: { data: TaxOfficeNotificationsOverview }) {
  const t = useTranslations('legal.kassenmeldung');
  const selfHosted = useDeployment().mode === 'selfhosted';
  if (data.mode === 'manual') {
    return (
      <section className="app-card legal-intro" data-testid="kassenmeldung-manual">
        <p>{t('intro')}</p>
        <p className="legal-hint">
          <Info aria-hidden="true" />
          <span>{selfHosted ? t('manual.text') : t('manual.textHosted')}</span>
        </p>
        <ol className="km-steps">
          <li>
            {t('manual.step1')} <Link href="/legal/elster">{t('manual.valuesLink')}</Link>
          </li>
          <li>
            {t('manual.step2')}{' '}
            <a href={ELSTER_FORM_URL} target="_blank" rel="noopener noreferrer">
              {t('manual.formLink')}
              <ExternalLink aria-hidden="true" />
            </a>
          </li>
          <li>{t('manual.step3')}</li>
          <li>{t('manual.step4')}</li>
        </ol>
      </section>
    );
  }
  return (
    <section className="app-card legal-intro" data-testid="kassenmeldung-automatic">
      <p>
        {t('intro')}{' '}
        <span className={`badge ${data.available ? 'badge--success' : 'badge--warning'}`}>
          {data.available ? t('automatic.badge') : t('automatic.unavailableBadge')}
        </span>
        {data.testMode && (
          <>
            {' '}
            <span className="badge badge--warning" data-testid="kassenmeldung-test-mode">
              {t('automatic.testBadge')}
            </span>
          </>
        )}
      </p>
      <p>{t('automatic.text', { months: data.policy.deadlineMonths })}</p>
      {!data.available && <p className="legal-hint">{t('automatic.unavailableText')}</p>}
      {data.testMode && <p className="legal-hint">{t('automatic.testText')}</p>}
      <p className="legal-card__text">
        {data.policy.notifyTseChange ? t('automatic.tseChangeYes') : t('automatic.tseChangeNo')}
      </p>
    </section>
  );
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div className={`km-check ${ok ? 'km-check--ok' : ''}`}>
      {ok ? <CircleCheck aria-hidden="true" /> : <CircleDashed aria-hidden="true" />}
      <div className="km-check__body">{children}</div>
    </div>
  );
}

function Requirements({
  data,
  organizationId,
}: {
  data: TaxOfficeNotificationsOverview;
  organizationId: string;
}) {
  const t = useTranslations('legal.kassenmeldung');
  const tMissing = useTranslations('legal.elster.missingItem');
  const apiErrorMessage = useApiErrorMessage();
  const setLegalForm = useSetLegalForm(organizationId);
  const [legalForm, setLegalFormValue] = useState<string>(data.legalForm ?? '');
  const missing = data.missing.filter((m) => m !== 'legalForm');

  return (
    <section
      className="app-card"
      aria-labelledby="km-req-title"
      data-testid="kassenmeldung-requirements"
    >
      <h2 id="km-req-title" className="legal-card__title">
        {t('requirements.title')}
      </h2>
      <p className="legal-card__text">{t('requirements.text')}</p>

      <Check ok={data.mandate === 'granted'}>
        <b>{t('requirements.mandate')}</b>
        <TaxNotificationMandateBlock organizationId={organizationId} canEdit />
      </Check>

      <Check ok={!!data.legalForm}>
        <b>{t('requirements.legalForm')}</b>
        <p className="legal-card__text">{t('requirements.legalFormText')}</p>
        <div className="km-inline">
          <select
            className="input"
            value={legalForm}
            onChange={(e) => setLegalFormValue(e.target.value)}
            aria-label={t('requirements.legalForm')}
            data-testid="kassenmeldung-legal-form"
          >
            <option value="">{t('requirements.legalFormChoose')}</option>
            {LEGAL_FORMS.map((form) => (
              <option key={form} value={form}>
                {t(`legalForms.${form}`)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={!legalForm || legalForm === data.legalForm || setLegalForm.isPending}
            onClick={() =>
              setLegalForm.mutate(legalForm, {
                onSuccess: () => toast.success(t('requirements.legalFormSaved')),
                onError: (e) => toast.error(apiErrorMessage(e, t('saveFailed'))),
              })
            }
            data-testid="kassenmeldung-legal-form-save"
          >
            {t('save')}
          </button>
        </div>
      </Check>

      <Check ok={missing.length === 0}>
        <b>{t('requirements.masterData')}</b>
        {missing.length === 0 ? (
          <p className="legal-card__text">{t('requirements.masterDataOk')}</p>
        ) : (
          <ul className="km-list">
            {missing.map((field) => (
              <li key={field}>
                {tMissing.has(field) ? tMissing(field) : field} –{' '}
                <Link href={MISSING_LINK[field] ?? '/settings?tab=org-tax'}>{t('fix')}</Link>
              </li>
            ))}
          </ul>
        )}
      </Check>

      <Check ok={data.noticesAcknowledged}>
        <b>{t('requirements.notices')}</b>
        <Notices notices={data.notices} organizationId={organizationId} />
      </Check>
    </section>
  );
}

function Notices({
  notices,
  organizationId,
}: {
  notices: ProviderNotice[];
  organizationId: string;
}) {
  const t = useTranslations('legal.kassenmeldung');
  const { formatDateTime } = useLocaleFormat();
  const apiErrorMessage = useApiErrorMessage();
  const acknowledge = useAcknowledgeNotices(organizationId);
  const [checked, setChecked] = useState(false);
  const open = notices.filter((n) => n.requiresAcknowledgement && !n.acknowledged);

  if (notices.length === 0) {
    return <p className="legal-card__text">{t('notices.unavailable')}</p>;
  }
  return (
    <div className="km-notices" data-testid="kassenmeldung-notices">
      <p className="legal-card__text">{t('notices.text')}</p>
      {notices.map((notice) => (
        <details
          key={notice.id}
          className="km-notice"
          data-testid={`kassenmeldung-notice-${notice.id}`}
        >
          <summary>
            {notice.title}
            {notice.requiresAcknowledgement && (
              <span
                className={`badge ${notice.acknowledged ? 'badge--success' : 'badge--neutral'}`}
              >
                {notice.acknowledged ? t('notices.acknowledged') : t('notices.required')}
              </span>
            )}
          </summary>
          <div className="km-notice__body">
            <NoticeMarkdown text={notice.body} />
          </div>
          {notice.acknowledged && notice.acknowledgedAt && (
            <p className="legal-card__text km-muted">
              {t('notices.acknowledgedBy', {
                email: notice.acknowledgedBy ?? '–',
                date: formatDateTime(notice.acknowledgedAt),
              })}
            </p>
          )}
        </details>
      ))}
      {open.length > 0 && (
        <div className="km-ack">
          <label className="km-ack__check">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              data-testid="kassenmeldung-notices-check"
            />
            <span>{t('notices.confirmLabel')}</span>
          </label>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={!checked || acknowledge.isPending}
            onClick={() =>
              acknowledge.mutate(
                open.map((n) => ({ id: n.id, version: n.version })),
                {
                  onSuccess: () => toast.success(t('notices.saved')),
                  onError: (e) => toast.error(apiErrorMessage(e, t('saveFailed'))),
                }
              )
            }
            data-testid="kassenmeldung-notices-confirm"
          >
            {t('notices.confirm')}
          </button>
        </div>
      )}
    </div>
  );
}

function PlannedSection({
  data,
  organizationId,
}: {
  data: TaxOfficeNotificationsOverview;
  organizationId: string;
}) {
  const t = useTranslations('legal.kassenmeldung');
  const apiErrorMessage = useApiErrorMessage();
  const validate = useValidateNotifications(organizationId);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const canCheck = data.mode === 'automatic' && data.available;
  // Eigene Installation: keine Cloud-TSE und keine bezahlten Veranstaltungen.
  const selfHosted = useDeployment().mode === 'selfhosted';

  return (
    <section
      className="app-card"
      aria-labelledby="km-plan-title"
      data-testid="kassenmeldung-planned"
    >
      <div className="km-section-head">
        <h2 id="km-plan-title" className="legal-card__title">
          {t('planned.title')}
        </h2>
        {canCheck && data.planned.length > 0 && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            disabled={validate.isPending}
            onClick={() =>
              validate.mutate(undefined, {
                onSuccess: (r) => setResult(r),
                onError: (e) => toast.error(apiErrorMessage(e, t('planned.checkFailed'))),
              })
            }
            data-testid="kassenmeldung-validate"
          >
            <FileSearch aria-hidden="true" />
            {validate.isPending ? t('planned.checking') : t('planned.check')}
          </button>
        )}
      </div>
      <p className="legal-card__text">{t(selfHosted ? 'planned.textSelfHosted' : 'planned.text')}</p>
      {data.planned.length === 0 ? (
        <p className="legal-hint">
          <Info aria-hidden="true" />
          <span>{t(selfHosted ? 'planned.emptySelfHosted' : 'planned.empty')}</span>
        </p>
      ) : (
        <div className="legal-tse-list">
          {data.planned.map((plan) => (
            <PlannedCard
              key={plan.establishmentKey}
              plan={plan}
              organizationId={organizationId}
              canPreview={canCheck}
              validation={result?.items.find((i) => i.establishmentKey === plan.establishmentKey)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function PlannedCard({
  plan,
  organizationId,
  canPreview,
  validation,
}: {
  plan: PlannedNotification;
  organizationId: string;
  canPreview: boolean;
  validation?: ValidationResult['items'][number];
}) {
  const t = useTranslations('legal.kassenmeldung');
  const { formatDate } = useLocaleFormat();
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState(false);
  const { taxpayer, systems } = plan.payload;
  const system = systems[0];
  const day = (d: string | null | undefined) => (d ? formatDate(d) : '–');

  const preview = async () => {
    setBusy(true);
    try {
      const file = await taxOfficeNotificationsApi.preview(organizationId, plan.establishmentKey);
      saveBlob(file.blob, file.filename ?? 'kassenmeldung-vorschau.pdf');
    } catch (e) {
      toast.error(apiErrorMessage(e, t('planned.previewFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="legal-tse" data-testid={`kassenmeldung-plan-${plan.kind}`}>
      <div className="legal-tse__head">
        <span className="legal-tse__kind">{plan.name || plan.address}</span>
        <span
          className={`badge ${plan.upToDate ? 'badge--success' : plan.decommissioned ? 'badge--neutral' : 'badge--warning'}`}
        >
          {plan.upToDate
            ? t('planned.upToDate')
            : plan.decommissioned
              ? t('planned.toDeregister')
              : t('planned.toNotify')}
        </span>
      </div>
      <dl className="legal-facts">
        <Fact label={t('fields.establishment')}>
          {t(plan.kind === 'organization' ? 'fields.home' : 'fields.venue')} · {plan.address}
        </Fact>
        <Fact label={t('fields.taxpayer')}>
          {taxpayer.name}
          {taxpayer.legalForm ? ` · ${t(`legalForms.${taxpayer.legalForm}`)}` : ''}
        </Fact>
        <Fact label={t('fields.taxNumber')}>
          <CopyValue value={taxpayer.taxNumber} mono />
        </Fact>
        {system && (
          <>
            <Fact label={t('fields.system')}>
              {system.software} · {system.model} · {t(`systemKinds.${system.kind}`)}
            </Fact>
            <Fact label={t('fields.serial')}>
              <CopyValue value={system.serialNumber} mono />
            </Fact>
            <Fact label={t('fields.acquired')}>{day(system.acquiredOn)}</Fact>
            <Fact label={t('fields.commissioned')}>{day(system.commissionedOn)}</Fact>
            {system.decommissionedOn && (
              <Fact label={t('fields.decommissioned')}>
                {day(system.decommissionedOn)}
                {system.decommissionReason ? ` · ${system.decommissionReason}` : ''}
              </Fact>
            )}
            {system.tse && (
              <Fact label={t('fields.tse')}>
                <span className="tse-mono" title={system.tse.serialNumber}>
                  {shortSerial(system.tse.serialNumber)}
                </span>
                {' · '}
                {system.tse.certificationId ?? '–'} ·{' '}
                {t('fields.tseSince', { date: day(system.tse.commissionedOn) })}
              </Fact>
            )}
          </>
        )}
      </dl>
      {validation && <ValidationBox validation={validation} />}
      {canPreview && (
        <div className="km-actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void preview()}
            disabled={busy}
            data-testid="kassenmeldung-preview"
          >
            <FileSearch aria-hidden="true" />
            {t('planned.preview')}
          </button>
        </div>
      )}
    </article>
  );
}

function ValidationBox({ validation }: { validation: ValidationResult['items'][number] }) {
  const t = useTranslations('legal.kassenmeldung');
  if (validation.error) {
    return <p className="auth-form__error">{validation.error.message}</p>;
  }
  return (
    <div
      className={validation.valid ? 'legal-success' : 'legal-warning'}
      data-testid="kassenmeldung-validation"
    >
      <p className="legal-warning__title">
        {validation.valid ? (
          <CircleCheck aria-hidden="true" />
        ) : (
          <TriangleAlert aria-hidden="true" />
        )}
        {validation.valid ? t('planned.valid') : t('planned.invalid')}
        {validation.derived?.taxOffice?.name
          ? ` · ${t('planned.taxOffice', { name: validation.derived.taxOffice.name })}`
          : ''}
      </p>
      <Issues issues={validation.issues} />
    </div>
  );
}

function Issues({ issues }: { issues: NotificationIssue[] }) {
  const t = useTranslations('legal.kassenmeldung');
  if (issues.length === 0) return null;
  return (
    <ul className="km-list">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`}>
          <span
            className={`badge ${issue.severity === 'error' ? 'badge--error' : 'badge--neutral'}`}
          >
            {t(issue.severity === 'error' ? 'issues.error' : 'issues.hint')}
          </span>{' '}
          {issue.message}
        </li>
      ))}
    </ul>
  );
}

function HistorySection({
  data,
  organizationId,
}: {
  data: TaxOfficeNotificationsOverview;
  organizationId: string;
}) {
  const t = useTranslations('legal.kassenmeldung');
  return (
    <section
      className="app-card"
      aria-labelledby="km-history-title"
      data-testid="kassenmeldung-history"
    >
      <h2 id="km-history-title" className="legal-card__title">
        {t('history.title')}
      </h2>
      {data.notifications.length === 0 ? (
        <p className="legal-hint">
          <Info aria-hidden="true" />
          <span>{t('history.empty')}</span>
        </p>
      ) : (
        <div className="legal-tse-list">
          {data.notifications.map((entry) => (
            <HistoryCard key={entry.id} entry={entry} organizationId={organizationId} />
          ))}
        </div>
      )}
    </section>
  );
}

const STATUS_TONE: Record<string, string> = {
  pending: 'badge--neutral',
  blocked: 'badge--warning',
  submitting: 'badge--neutral',
  submitted: 'badge--success',
  failed: 'badge--error',
};

/** Gesperrt aus einem Grund, den nur der Betreiber klären kann (nicht der Verein). */
const OPERATOR_BLOCKED_REASONS = new Set(['tse_certification_invalid']);

function HistoryCard({
  entry,
  organizationId,
}: {
  entry: TaxOfficeNotificationEntry;
  organizationId: string;
}) {
  const t = useTranslations('legal.kassenmeldung');
  const { formatDate, formatDateTime } = useLocaleFormat();
  const apiErrorMessage = useApiErrorMessage();
  const retry = useRetryNotification(organizationId);
  const [busy, setBusy] = useState(false);
  const operatorBlocked =
    entry.status === 'blocked' && !!entry.blockedReason && OPERATOR_BLOCKED_REASONS.has(entry.blockedReason);

  const download = async () => {
    setBusy(true);
    try {
      const file = await taxOfficeNotificationsApi.receipt(organizationId, entry.id);
      saveBlob(
        file.blob,
        file.filename ?? `kassenmeldung-${entry.providerReference ?? entry.id}.pdf`
      );
    } catch (e) {
      toast.error(apiErrorMessage(e, t('history.downloadFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="legal-tse" data-testid={`kassenmeldung-entry-${entry.status}`}>
      <div className="legal-tse__head">
        <span className="legal-tse__kind">
          {t(`kinds.${entry.kind}`)} · {entry.establishmentName || entry.establishmentAddress}
        </span>
        <span className="km-badges">
          <span className={`badge ${STATUS_TONE[entry.status] ?? 'badge--neutral'}`}>
            {operatorBlocked ? t('status.blockedOperator') : t(`status.${entry.status}`)}
          </span>
          {entry.testMode && <span className="badge badge--warning">{t('history.testCase')}</span>}
        </span>
      </div>
      <dl className="legal-facts">
        {entry.status === 'submitted' ? (
          <>
            <Fact label={t('history.submittedAt')}>
              {entry.submittedAt ? formatDateTime(entry.submittedAt) : '–'}
            </Fact>
            <Fact label={t('history.transferTicket')}>
              <CopyValue value={entry.providerReference} mono />
            </Fact>
            {entry.taxOffice && (
              <Fact label={t('history.taxOffice')}>
                {entry.taxOffice.name ?? '–'} ({entry.taxOffice.number})
              </Fact>
            )}
          </>
        ) : (
          <>
            <Fact label={t('history.due')}>{formatDate(entry.dueAt)}</Fact>
            {entry.status === 'blocked' && entry.blockedReason && (
              <Fact label={t('history.waitingFor')}>{t(`blocked.${entry.blockedReason}`)}</Fact>
            )}
            {entry.status === 'pending' && entry.nextAttemptAt && (
              <Fact label={t('history.nextAttempt')}>{formatDateTime(entry.nextAttemptAt)}</Fact>
            )}
          </>
        )}
        <Fact label={t('history.reason')}>
          {entry.reasons.map((r) => (t.has(`reasons.${r}`) ? t(`reasons.${r}`) : r)).join(', ')}
        </Fact>
      </dl>
      {entry.lastError && entry.status !== 'submitted' && (
        <p className="auth-form__error">
          {t('history.error', { message: entry.lastError.message ?? entry.lastError.code ?? '' })}
        </p>
      )}
      <Issues issues={entry.issues} />
      <div className="km-actions">
        {entry.receiptAvailable && (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => void download()}
            disabled={busy}
            data-testid="kassenmeldung-receipt"
          >
            <Download aria-hidden="true" />
            {t('history.receipt')}
          </button>
        )}
        {(entry.status === 'failed' || (entry.status === 'blocked' && !operatorBlocked)) && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            disabled={retry.isPending}
            onClick={() =>
              retry.mutate(entry.id, {
                onSuccess: (r) =>
                  r.status === 'submitted'
                    ? toast.success(t('history.retried'))
                    : toast.success(t('history.retryQueued')),
                onError: (e) => toast.error(apiErrorMessage(e, t('history.retryFailed'))),
              })
            }
            data-testid="kassenmeldung-retry"
          >
            <RotateCw aria-hidden="true" />
            {t('history.retry')}
          </button>
        )}
      </div>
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
