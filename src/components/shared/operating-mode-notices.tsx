'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '@openeos/ui';

import { useDeployment } from '@/components/providers/setup-provider';
import { CountrySelect } from '@/components/shared/country-select';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ModalPanel } from '@/components/shared/modal-panel';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useTseComingSoon } from '@/hooks/use-integrations';
import { organizationsApi } from '@/lib/api-client';
import { countryName } from '@/lib/countries';
import {
  AT_RKSV_URL,
  countriesFaqUrl,
  operatingModeDocsUrl,
  selfHostedTseDocsUrl,
  tseFaqUrl,
  type CountryNoticeKind,
  type LegacyNoticeKind,
} from '@/lib/operating-mode';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Lädt die aktuelle Organisation neu (nach Land festlegen oder Wechsel der
 * Betriebsart), damit Dashboard, Einstellungen und Hinweise sofort den
 * neuen Stand zeigen.
 */
export function useRefreshCurrentOrganization() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    const current = useAuthStore.getState().currentOrganization;
    if (!current) return;
    const response = await organizationsApi.get(current.organizationId);
    const latest = useAuthStore.getState().currentOrganization;
    if (latest?.organizationId === current.organizationId) {
      useAuthStore.getState().setCurrentOrganization({ ...latest, organization: response.data });
    }
    queryClient.invalidateQueries({ queryKey: ['organizations'] });
    queryClient.invalidateQueries({ queryKey: ['operating-mode', current.organizationId] });
  }, [queryClient]);
}

/* ── Rahmen ────────────────────────────────────────────────────────── */

/**
 * Markup wie <Banner> aus @openeos/ui, aber mit <div> statt <p> um den
 * Inhalt: hier stehen Absätze, Listen und Formulare.
 */
export function NoticeBanner({
  tone,
  title,
  children,
  testId,
  onDismiss,
}: {
  tone: 'info' | 'warn';
  title: string;
  children: ReactNode;
  testId?: string;
  onDismiss?: () => void;
}) {
  const t = useTranslations('operatingMode');
  return (
    <div
      className={['mode-notice', onDismiss ? 'mode-notice--dismissible' : ''].filter(Boolean).join(' ')}
      data-testid={testId}
    >
      <div className={`oe-banner oe-banner--${tone}`} role="status">
        <span className="oe-banner__ico">
          <Icon name={tone === 'warn' ? 'alert' : 'info'} />
        </span>
        <div className="mode-notice__content">
          <b>{title}</b>
          {children}
        </div>
      </div>
      {onDismiss && (
        <button type="button" className="mode-notice__dismiss" onClick={onDismiss} aria-label={t('dismiss')}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

/* ── Länderhinweise ────────────────────────────────────────────────── */

/**
 * Länderhinweis (neutral, immer „keine Steuerberatung“): Deutschland (TSE),
 * Österreich (RKSV), Schweiz, alle anderen Länder.
 */
export function CountryNotice({ kind }: { kind: CountryNoticeKind }) {
  const t = useTranslations('operatingMode.countryNotice');
  const locale = useLocale();
  const tseComingSoon = useTseComingSoon();
  // Eigene Installation: keine Cloud-TSE von OpenEOS, keine Bescheinigung.
  const selfHosted = useDeployment().mode === 'selfhosted';
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="notice-link">
      {label}
    </a>
  );
  const docs = link(operatingModeDocsUrl(locale), t('docsLink'));
  const extra =
    kind === 'de'
      ? link(selfHosted ? selfHostedTseDocsUrl(locale) : tseFaqUrl(locale), t('faqLink'))
      : kind === 'at'
        ? link(AT_RKSV_URL, t('at.sourceLink'))
        : kind === 'other'
          ? link(countriesFaqUrl(locale), t('faqLink'))
          : null;

  return (
    <NoticeBanner tone="info" title={t(`${kind}.title`)} testId={`country-notice-${kind}`}>
      <p className="mode-notice__p">
        {t(
          kind !== 'de'
            ? `${kind}.text`
            : selfHosted
              ? 'de.textSelfHosted'
              : tseComingSoon
                ? 'de.textComingSoon'
                : 'de.text',
        )}
      </p>
      <p className="mode-notice__p mode-notice__muted">
        {t('noTaxAdvice')} {docs}
        {extra ? <> · {extra}</> : null}
      </p>
    </NoticeBanner>
  );
}

/* ── Bestand ───────────────────────────────────────────────────────── */

/**
 * Bestand („Alle Funktionen (Bestand)“): in Deutschland oder ohne Land der
 * deutliche Hinweis auf die TSE-Pflicht mit der Bitte um Land und
 * Betriebsart, sonst die sanfte Bitte, die Betriebsart zu bestätigen. Kein
 * automatischer Wechsel. Auf einer eigenen Installation ohne Verweis auf
 * die Cloud-TSE von OpenEOS (gibt es dort nicht), dafür mit dem Hinweis auf
 * `ALLOW_CASH_WITHOUT_TSE` und der Doku zum Selbstbetrieb.
 */
export function LegacyNotice({
  kind,
  hasCountry,
  isAdmin,
  action,
  onDismiss,
}: {
  kind: LegacyNoticeKind;
  hasCountry: boolean;
  isAdmin: boolean;
  /** z. B. Link zu den Einstellungen (Dashboard). */
  action?: ReactNode;
  onDismiss?: () => void;
}) {
  const t = useTranslations('operatingMode.legacy');
  const locale = useLocale();
  const tseComingSoon = useTseComingSoon();
  const selfHosted = useDeployment().mode === 'selfhosted';

  if (kind === 'confirm') {
    return (
      <NoticeBanner tone="info" title={t('confirm.title')} testId="legacy-notice-confirm" onDismiss={onDismiss}>
        <p className="mode-notice__p">{t('confirm.text')}</p>
        {!isAdmin && <p className="mode-notice__p mode-notice__muted">{t('adminOnly')}</p>}
        {action ? <p className="mode-notice__p">{action}</p> : null}
      </NoticeBanner>
    );
  }

  return (
    <NoticeBanner tone="warn" title={t('de.title')} testId="legacy-notice-de" onDismiss={onDismiss}>
      <p
        className="mode-notice__p"
        data-tse-coming-soon={(!selfHosted && tseComingSoon) || undefined}
        data-self-hosted={selfHosted || undefined}
      >
        {t(selfHosted ? 'de.textSelfHosted' : tseComingSoon ? 'de.textComingSoon' : 'de.text')}
      </p>
      {selfHosted && <p className="mode-notice__p">{t('de.operatorSelfHosted')}</p>}
      {!hasCountry && <p className="mode-notice__p">{t('de.noCountry')}</p>}
      {!isAdmin && <p className="mode-notice__p mode-notice__muted">{t('adminOnly')}</p>}
      <p className="mode-notice__p mode-notice__muted">
        {t('noTaxAdvice')}{' '}
        <a
          href={selfHosted ? selfHostedTseDocsUrl(locale) : tseFaqUrl(locale)}
          target="_blank"
          rel="noopener noreferrer"
          className="notice-link"
        >
          {selfHosted ? t('docsLink') : t('faqLink')}
        </a>
        {action ? <> · {action}</> : null}
      </p>
    </NoticeBanner>
  );
}

/* ── Bargeld ohne TSE (eigene Installation) ─────────────────────────── */

/**
 * Dauerhafte Warnung (nicht wegklickbar): Der Betreiber der eigenen
 * Installation hat Bargeld ohne TSE mit `ALLOW_CASH_WITHOUT_TSE` freigegeben
 * und die Organisation (Deutschland, „Alle Funktionen“, keine TSE) nimmt
 * deshalb Bargeld an – § 146a AO.
 */
export function CashWithoutTseNotice({ action }: { action?: ReactNode }) {
  const t = useTranslations('operatingMode.cashWithoutTse');
  const locale = useLocale();
  return (
    <NoticeBanner tone="warn" title={t('title')} testId="cash-without-tse-notice">
      <p className="mode-notice__p">{t('text')}</p>
      <p className="mode-notice__p mode-notice__muted">
        {t('noTaxAdvice')}{' '}
        <a href={selfHostedTseDocsUrl(locale)} target="_blank" rel="noopener noreferrer" className="notice-link">
          {t('docsLink')}
        </a>
        {action ? <> · {action}</> : null}
      </p>
    </NoticeBanner>
  );
}

/* ── Land festlegen (einmal) ───────────────────────────────────────── */

/** Bitte um das Land mit Formular (Admins) — einmal selbst, danach nur der Support. */
export function SetCountryNotice({ isAdmin, action }: { isAdmin: boolean; action?: ReactNode }) {
  const t = useTranslations('operatingMode.setCountry');
  const selfHosted = useDeployment().mode === 'selfhosted';
  return (
    <NoticeBanner tone="warn" title={t('title')} testId="set-country-notice">
      <p className="mode-notice__p">{t(selfHosted ? 'textSelfHosted' : 'text')}</p>
      {isAdmin ? <SetCountryForm /> : <p className="mode-notice__p mode-notice__muted">{t('adminOnly')}</p>}
      {action ? <p className="mode-notice__p">{action}</p> : null}
    </NoticeBanner>
  );
}

function SetCountryForm() {
  const t = useTranslations('operatingMode.setCountry');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const refresh = useRefreshCurrentOrganization();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId ?? '');
  const selfHosted = useDeployment().mode === 'selfhosted';
  const [country, setCountry] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  const save = async () => {
    setPending(true);
    try {
      await organizationsApi.setCountry(organizationId, country);
      await refresh();
      toast.success(t('saved', { country: countryName(country, locale) }));
      setConfirming(false);
    } catch (error) {
      toast.error(apiErrorMessage(error, tCommon('error')));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mode-notice__form">
      <label className="auth-field mode-notice__field">
        <span>{t('label')}</span>
        <CountrySelect value={country} onChange={setCountry} />
      </label>
      <button type="button" className="btn btn--primary" disabled={!country} onClick={() => setConfirming(true)}>
        {t('submit')}
      </button>
      {confirming && (
        <ConfirmDialog
          id="set-country-dialog"
          title={t('confirmTitle')}
          confirmLabel={t('confirm')}
          pending={pending}
          onConfirm={() => void save()}
          onCancel={() => setConfirming(false)}
        >
          <p>{t(selfHosted ? 'confirmTextSelfHosted' : 'confirmText', { country: countryName(country, locale) })}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Mindestlänge des Grunds beim Ändern des Landes (wie die API). */
export const COUNTRY_CHANGE_REASON_MIN = 5;

/**
 * Eigene Installation: der Betreiber (Super-Admin, das Konto aus der
 * Ersteinrichtung) ändert ein schon gesetztes Land — mit Grund, der im
 * Verlauf und im Admin-Protokoll steht. Gehostet macht das der Support.
 */
export function ChangeCountryButton({ current }: { current: string }) {
  const t = useTranslations('operatingMode.changeCountry');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const refresh = useRefreshCurrentOrganization();
  const queryClient = useQueryClient();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId ?? '');
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const ready = !!country && country !== current && reason.trim().length >= COUNTRY_CHANGE_REASON_MIN;

  const close = () => {
    setOpen(false);
    setCountry('');
    setReason('');
  };

  const save = async () => {
    setPending(true);
    try {
      await organizationsApi.setCountry(organizationId, country, reason.trim());
      await refresh();
      void queryClient.invalidateQueries({ queryKey: ['operating-mode', organizationId] });
      toast.success(t('saved', { country: countryName(country, locale) }));
      close();
    } catch (error) {
      toast.error(apiErrorMessage(error, tCommon('error')));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="change-country">
        {t('button')}
      </button>
      {open && (
        <ConfirmDialog
          id="change-country-dialog"
          title={t('title')}
          confirmLabel={t('confirm')}
          pending={pending}
          confirmDisabled={!ready}
          onConfirm={() => void save()}
          onCancel={close}
        >
          <p>{t('text', { country: countryName(current, locale) })}</p>
          <label className="auth-field">
            <span>{t('label')}</span>
            <CountrySelect value={country} onChange={setCountry} />
          </label>
          <label className="auth-field">
            <span>{t('reason')}</span>
            <textarea
              className="textarea"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('reasonPlaceholder')}
              data-testid="change-country-reason"
            />
          </label>
        </ConfirmDialog>
      )}
    </>
  );
}

/* ── Rückfrage ─────────────────────────────────────────────────────── */

export function ConfirmDialog({
  id,
  title,
  confirmLabel,
  children,
  pending,
  danger,
  confirmDisabled,
  onConfirm,
  onCancel,
}: {
  id: string;
  title: string;
  confirmLabel: string;
  children: ReactNode;
  pending: boolean;
  danger?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const tCommon = useTranslations('common');
  const close = pending ? () => {} : onCancel;

  useEffect(() => {
    if (pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pending, onCancel]);

  return (
    <div className="modal__overlay" onClick={close}>
      <ModalPanel titleId={`${id}-title`} className="modal__panel--sm">
        <div className="modal__head">
          <h2 id={`${id}-title`}>{title}</h2>
          <DialogCloseButton onClick={close} />
        </div>
        <div className="modal__body mode-dialog" data-testid={id}>
          {children}
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={pending}>
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            className={danger ? 'btn btn--danger' : 'btn btn--primary'}
            onClick={onConfirm}
            disabled={pending || confirmDisabled}
          >
            {pending ? tCommon('saving') : confirmLabel}
          </button>
        </div>
      </ModalPanel>
    </div>
  );
}
