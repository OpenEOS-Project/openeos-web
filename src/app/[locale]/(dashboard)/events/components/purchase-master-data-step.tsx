'use client';

import { type FormEvent, useState } from 'react';

import { useLocale, useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';
import '@/styles/legal.css';
import {
  isKassenmeldungAutomatic,
  needsMandate,
  validatePurchaseMasterData,
  validateVenue,
} from '@/utils/purchase-master-data';
import { useQueryClient } from '@tanstack/react-query';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { taxOfficeNotificationsKey } from '@/hooks/use-tax-office-notifications';

import { billingApi, taxOfficeNotificationsApi } from '@/lib/api-client';
import { normalizeVatId } from '@/lib/dsfinvk';
import {
  GERMAN_STATES,
  GERMAN_STATE_CODES,
  normalizeWIdNr,
  parseGermanTaxNumber,
  taxNumberDigits,
} from '@/lib/german-tax-number';
import { taxNotificationDocsUrl } from '@/lib/tax-notification';

import type {
  EventVenue,
  PurchaseMasterDataField,
  PurchaseMasterDataStatus,
  PurchaseMasterDataValues,
} from '@/types/billing';
import { LEGAL_FORMS, type LegalForm, type ProviderNotice } from '@/types/tax-office-notifications';

import { NoticeMarkdown } from '../../legal/components/notice-markdown';

const EMPTY_VENUE: EventVenue = { name: '', street: '', zip: '', city: '' };

interface PurchaseMasterDataStepProps {
  organizationId: string;
  status: PurchaseMasterDataStatus;
  /** Was laut API fehlt (mit der aktuellen Wahl zur Cloud-TSE). */
  missing: PurchaseMasterDataField[];
  /** Freischaltung mit Cloud-TSE (DE): Steuernummer oder USt-IdNr. ist Pflicht. */
  withTse: boolean;
  /** Formular-ID, damit der Knopf im Dialogfuß absenden kann. */
  formId: string;
  /** Veranstaltung des Dialogs (Festort wird mit ihr gespeichert). */
  eventId?: string;
  /** Gespeicherter Festort; `null`/fehlt = an der Anschrift der Organisation. */
  venue?: EventVenue | null;
  onSaved: (status: PurchaseMasterDataStatus, venue?: EventVenue | null) => void;
  onPendingChange?: (pending: boolean) => void;
  /**
   * Automatische Kassenmeldung und es fehlt etwas: Rechtsform (vorbelegt,
   * wenn schon gesetzt) und die noch nicht bestätigten Hinweise der
   * Steuerverwaltung — gespeichert über die Endpunkte der Kassenmeldung.
   */
  kassenmeldung?: { legalForm: LegalForm | null; notices: ProviderNotice[] };
}

/**
 * Schritt „Angaben zu deiner Organisation“ im Aktivierungsdialog: Die
 * Registrierung fragt keine Steuerdaten; erst vor dem ersten Kauf braucht
 * es offiziellen Namen und Rechnungsanschrift, mit Cloud-TSE zusätzlich
 * Steuernummer oder USt-IdNr. Gespeichert wird in die Organisation
 * (dieselben Felder wie Einstellungen → Steuerangaben/Kontakt), danach
 * geht es zur Zahlung weiter.
 */
export function PurchaseMasterDataStep({
  organizationId,
  status,
  missing,
  withTse,
  formId,
  eventId,
  venue: initialVenue,
  onSaved,
  onPendingChange,
  kassenmeldung,
}: PurchaseMasterDataStepProps) {
  const t = useTranslations('events.checkout.masterData');
  const tKm = useTranslations('legal.kassenmeldung');
  const queryClient = useQueryClient();
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const [values, setValues] = useState<PurchaseMasterDataValues>({
    ...status.values,
    taxState: status.values.taxState ?? '',
    wIdNr: status.values.wIdNr ?? '',
  });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const german = (status.country ?? 'DE').toUpperCase() === 'DE';
  const taxNotification = withTse && german && !!status.mandate;
  const askMandate = needsMandate(status, withTse);
  // Ohne automatische Kassenmeldung meldet der Verein selbst in Mein ELSTER.
  const automatic = isKassenmeldungAutomatic(status);
  const [mandate, setMandate] = useState(false);
  const [elsewhere, setElsewhere] = useState(!!initialVenue);
  const [venue, setVenue] = useState<EventVenue>(initialVenue ?? EMPTY_VENUE);
  const [legalForm, setLegalForm] = useState<string>(kassenmeldung?.legalForm ?? '');
  const [noticesConfirmed, setNoticesConfirmed] = useState(false);

  const errors = validatePurchaseMasterData(values, { withTse, country: status.country });
  const venueErrors = taxNotification && eventId ? validateVenue(venue, elsewhere) : {};
  const mandateError = askMandate && !mandate;
  const legalFormError = !!kassenmeldung && !legalForm;
  const noticesError = !!kassenmeldung && kassenmeldung.notices.length > 0 && !noticesConfirmed;
  const show = (key: keyof PurchaseMasterDataValues) => {
    const err = submitted ? errors[key] : undefined;
    return err ? t(`errors.${err}`) : undefined;
  };
  const set =
    (key: keyof PurchaseMasterDataValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((prev) => ({ ...prev, [key]: e.target.value }));
  const parsedTax = parseGermanTaxNumber(values.taxNumber, values.taxState || null);
  const digits = taxNumberDigits(values.taxNumber)?.length ?? 0;
  const federal = digits === 13 && parsedTax.valid;
  const showStateSelect = german && withTse && !federal;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setError(null);
    if (
      Object.keys(errors).length > 0 ||
      Object.keys(venueErrors).length > 0 ||
      mandateError ||
      legalFormError ||
      noticesError
    )
      return;
    setPending(true);
    onPendingChange?.(true);
    try {
      if (kassenmeldung) {
        if (legalForm !== kassenmeldung.legalForm) {
          await taxOfficeNotificationsApi.setLegalForm(organizationId, legalForm);
        }
        if (kassenmeldung.notices.length > 0) {
          await taxOfficeNotificationsApi.acknowledgeNotices(
            organizationId,
            kassenmeldung.notices.map((n) => ({ id: n.id, version: n.version }))
          );
        }
      }
      const response = await billingApi.savePurchaseMasterData(organizationId, {
        legalName: values.legalName.trim(),
        street: values.street.trim(),
        zip: values.zip.trim(),
        city: values.city.trim(),
        ...(withTse || values.taxNumber.trim() || status.values.taxNumber
          ? { taxNumber: values.taxNumber.trim() }
          : {}),
        ...(withTse || values.vatId.trim() || status.values.vatId
          ? { vatId: normalizeVatId(values.vatId, status.country) }
          : {}),
        ...(taxNotification
          ? {
              taxState: federal ? (parsedTax.state ?? null) : values.taxState || null,
              wIdNr: normalizeWIdNr(values.wIdNr ?? ''),
            }
          : {}),
        ...(taxNotification && eventId
          ? {
              eventId,
              venue: elsewhere
                ? {
                    name: venue.name.trim(),
                    street: venue.street.trim(),
                    zip: venue.zip.trim(),
                    city: venue.city.trim(),
                  }
                : null,
            }
          : {}),
        ...(askMandate && mandate && status.mandate
          ? { transmissionMandate: true, transmissionMandateVersion: status.mandate.version }
          : {}),
      });
      if (kassenmeldung) {
        await queryClient.invalidateQueries({
          queryKey: taxOfficeNotificationsKey(organizationId),
        });
      }
      onSaved(response.data, taxNotification && eventId ? (elsewhere ? venue : null) : undefined);
    } catch (err) {
      setError(apiErrorMessage(err, t('saveFailed')));
    } finally {
      setPending(false);
      onPendingChange?.(false);
    }
  };

  const flagged = (field: PurchaseMasterDataField) => missing.includes(field);
  const field = (
    key: keyof PurchaseMasterDataValues,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
    required = true
  ) => (
    <label className="auth-field" htmlFor={`purchase-md-${key}`}>
      <span>
        {label} {required && <span className="auth-field__req">*</span>}
      </span>
      <input
        id={`purchase-md-${key}`}
        className={`input${show(key) ? 'input--error' : ''}`}
        value={values[key] ?? ''}
        onChange={set(key)}
        aria-invalid={!!show(key)}
        disabled={pending}
        data-testid={`purchase-md-${key}`}
        {...props}
      />
      {show(key) && (
        <span className="auth-field__error" role="alert">
          {show(key)}
        </span>
      )}
    </label>
  );

  const venueField = (
    key: keyof EventVenue,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => {
    const err = submitted ? venueErrors[key] : undefined;
    return (
      <label className="auth-field" htmlFor={`purchase-md-venue-${key}`}>
        <span>
          {label} <span className="auth-field__req">*</span>
        </span>
        <input
          id={`purchase-md-venue-${key}`}
          className={`input${err ? 'input--error' : ''}`}
          value={venue[key]}
          onChange={(e) => setVenue((prev) => ({ ...prev, [key]: e.target.value }))}
          aria-invalid={!!err}
          disabled={pending}
          data-testid={`purchase-md-venue-${key}`}
          {...props}
        />
        {err && (
          <span className="auth-field__error" role="alert">
            {t('errors.required')}
          </span>
        )}
      </label>
    );
  };

  return (
    <form
      id={formId}
      onSubmit={submit}
      noValidate
      data-testid="purchase-master-data"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      <div>
        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink)' }}>{t('title')}</div>
        <p
          style={{
            fontSize: 13,
            color: 'color-mix(in oklab, var(--ink) 65%, transparent)',
            margin: '4px 0 0',
          }}
        >
          {taxNotification
            ? automatic
              ? t('textWithNotification')
              : t('textWithSelfNotification')
            : withTse
              ? t('textWithTse')
              : t('text')}
        </p>
      </div>

      {field('legalName', t('legalName'), {
        placeholder: t('legalNamePlaceholder'),
        autoComplete: 'organization',
        maxLength: 200,
        autoFocus: flagged('legalName'),
      })}
      {field('street', t('street'), { autoComplete: 'street-address', maxLength: 200 })}
      <div className="field-row field-row--narrow-start">
        {field('zip', t('zip'), {
          autoComplete: 'postal-code',
          inputMode: 'numeric',
          maxLength: 10,
        })}
        {field('city', t('city'), { autoComplete: 'address-level2', maxLength: 100 })}
      </div>

      {withTse && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid color-mix(in oklab, var(--ink) 8%, transparent)',
          }}
          data-testid="purchase-md-tax"
        >
          <div style={{ fontSize: 13, color: 'var(--ink)' }}>
            <b>{taxNotification ? t('taxTitleNotification') : t('taxTitle')}</b>
            <span
              style={{
                display: 'block',
                fontSize: 12,
                color: 'color-mix(in oklab, var(--ink) 55%, transparent)',
              }}
            >
              {taxNotification ? t('taxHintNotification') : t('taxHint')}
            </span>
          </div>
          {field(
            'taxNumber',
            t('taxNumber'),
            {
              placeholder: t('taxNumberPlaceholder'),
              inputMode: 'numeric',
              autoComplete: 'off',
              maxLength: 30,
              autoFocus: !flagged('legalName') && flagged('taxNumber'),
            },
            taxNotification
          )}
          {showStateSelect && (
            <label className="auth-field" htmlFor="purchase-md-taxState">
              <span>
                {t('taxState')} <span className="auth-field__req">*</span>
              </span>
              <select
                id="purchase-md-taxState"
                className={`input${show('taxState') ? 'input--error' : ''}`}
                value={values.taxState ?? ''}
                onChange={set('taxState')}
                aria-invalid={!!show('taxState')}
                disabled={pending}
                data-testid="purchase-md-taxState"
              >
                <option value="">{t('taxStatePlaceholder')}</option>
                {GERMAN_STATE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {GERMAN_STATES[code]}
                  </option>
                ))}
              </select>
              <span
                style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 55%, transparent)' }}
              >
                {t('taxStateHint')}
              </span>
              {show('taxState') && (
                <span className="auth-field__error" role="alert">
                  {show('taxState')}
                </span>
              )}
            </label>
          )}
          {taxNotification && parsedTax.valid && parsedTax.federal && (
            <p
              style={{
                fontSize: 12,
                margin: 0,
                color: 'color-mix(in oklab, var(--ink) 65%, transparent)',
              }}
              data-testid="purchase-md-elster"
            >
              {t('taxElster', {
                state: parsedTax.state ? GERMAN_STATES[parsedTax.state] : '–',
                number: parsedTax.federal,
              })}
            </p>
          )}
          {field(
            'vatId',
            t('vatId'),
            { placeholder: t('vatIdPlaceholder'), autoComplete: 'off', maxLength: 20 },
            false
          )}
          {taxNotification &&
            field(
              'wIdNr',
              t('wIdNr'),
              { placeholder: t('wIdNrPlaceholder'), autoComplete: 'off', maxLength: 20 },
              false
            )}
        </div>
      )}

      {taxNotification && eventId && (
        <fieldset
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid color-mix(in oklab, var(--ink) 8%, transparent)',
            margin: 0,
          }}
          data-testid="purchase-md-venue"
        >
          <legend style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', padding: '0 4px' }}>
            {t('venueQuestion')}
          </legend>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="radio"
                name="purchase-md-venue"
                checked={!elsewhere}
                onChange={() => setElsewhere(false)}
                disabled={pending}
                data-testid="purchase-md-venue-home"
              />
              {t('venueHomePlain')}
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="radio"
                name="purchase-md-venue"
                checked={elsewhere}
                onChange={() => setElsewhere(true)}
                disabled={pending}
                data-testid="purchase-md-venue-elsewhere"
              />
              {t('venueElsewhere')}
            </label>
          </div>
          {elsewhere && (
            <>
              {venueField('name', t('venueName'), {
                placeholder: t('venueNamePlaceholder'),
                maxLength: 200,
              })}
              {venueField('street', t('street'), { maxLength: 200 })}
              <div className="field-row field-row--narrow-start">
                {venueField('zip', t('zip'), { inputMode: 'numeric', maxLength: 10 })}
                {venueField('city', t('city'), { maxLength: 100 })}
              </div>
            </>
          )}
          <span style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 55%, transparent)' }}>
            {t('venueHint')}
          </span>
        </fieldset>
      )}

      {taxNotification && !automatic && (
        <p
          style={{ fontSize: 13, color: 'var(--ink)', margin: 0 }}
          data-testid="purchase-md-self-notification"
        >
          {t.rich('selfNotification', {
            link: (chunks) => (
              <Link href="/legal/elster" target="_blank">
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}

      {taxNotification && kassenmeldung && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid color-mix(in oklab, var(--ink) 8%, transparent)',
            fontSize: 13,
          }}
          data-testid="purchase-md-kassenmeldung"
        >
          <div style={{ color: 'var(--ink)' }}>
            <b>{t('kmTitle')}</b>
            <span
              style={{
                display: 'block',
                fontSize: 12,
                color: 'color-mix(in oklab, var(--ink) 55%, transparent)',
              }}
            >
              {t('kmText')}
            </span>
          </div>
          <label className="auth-field" htmlFor="purchase-md-legalForm">
            <span>
              {t('legalForm')} <span className="auth-field__req">*</span>
            </span>
            <select
              id="purchase-md-legalForm"
              className={`input${submitted && legalFormError ? 'input--error' : ''}`}
              value={legalForm}
              onChange={(e) => setLegalForm(e.target.value)}
              aria-invalid={submitted && legalFormError}
              disabled={pending}
              data-testid="purchase-md-legalForm"
            >
              <option value="">{t('legalFormChoose')}</option>
              {LEGAL_FORMS.map((form) => (
                <option key={form} value={form}>
                  {tKm(`legalForms.${form}`)}
                </option>
              ))}
            </select>
            {submitted && legalFormError && (
              <span className="auth-field__error" role="alert">
                {t('errors.legalFormRequired')}
              </span>
            )}
          </label>
          {kassenmeldung.notices.length > 0 && (
            <div className="km-notices" data-testid="purchase-md-notices">
              {kassenmeldung.notices.map((notice) => (
                <details key={notice.id} className="km-notice">
                  <summary>{notice.title}</summary>
                  <div className="km-notice__body">
                    <NoticeMarkdown text={notice.body} />
                  </div>
                </details>
              ))}
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={noticesConfirmed}
                  onChange={(e) => setNoticesConfirmed(e.target.checked)}
                  disabled={pending}
                  aria-invalid={submitted && noticesError}
                  data-testid="purchase-md-notices-checkbox"
                  style={{ marginTop: 3 }}
                />
                <span>
                  {t('noticesLabel')} <span className="auth-field__req">*</span>
                </span>
              </label>
              {submitted && noticesError && (
                <span className="auth-field__error" role="alert">
                  {t('errors.noticesRequired')}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {taxNotification && askMandate && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid color-mix(in oklab, var(--ink) 8%, transparent)',
            fontSize: 13,
          }}
          data-testid="purchase-md-mandate"
        >
          {status.mandate?.status === 'revoked' && (
            <span data-testid="purchase-md-mandate-revoked">{t('mandateRevoked')}</span>
          )}
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input
              type="checkbox"
              checked={mandate}
              onChange={(e) => setMandate(e.target.checked)}
              disabled={pending}
              aria-invalid={submitted && mandateError}
              data-testid="purchase-md-mandate-checkbox"
              style={{ marginTop: 3 }}
            />
            <span>
              {status.mandate?.text} <span className="auth-field__req">*</span>
            </span>
          </label>
          {submitted && mandateError && (
            <span className="auth-field__error" role="alert">
              {t('errors.mandateRequired')}
            </span>
          )}
          <a
            href={taxNotificationDocsUrl(locale)}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12 }}
          >
            {t('mandateDocs')}
          </a>
        </div>
      )}

      <p
        style={{
          fontSize: 12,
          color: 'color-mix(in oklab, var(--ink) 55%, transparent)',
          margin: 0,
        }}
      >
        {t('savedTo')}
      </p>

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            background: 'color-mix(in oklab, var(--danger) 10%, var(--paper))',
            color: 'var(--danger)',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}
    </form>
  );
}
