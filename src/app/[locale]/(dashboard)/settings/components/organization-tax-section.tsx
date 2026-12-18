'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Banner, Icon } from '@openeos/ui';

import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useUpdateCurrentOrganizationSettings } from '@/hooks/use-organizations';
import { isValidTaxNumber, isValidVatId, missingMasterData, normalizeVatId } from '@/lib/dsfinvk';
import {
  GERMAN_STATES,
  GERMAN_STATE_CODES,
  isValidWIdNr,
  normalizeWIdNr,
  parseGermanTaxNumber,
  taxNumberDigits,
} from '@/lib/german-tax-number';
import { useAuthStore } from '@/stores/auth-store';
import type { OrganizationSettings } from '@/types/organization';

import { usePermissions } from '@/hooks/use-permissions';

import { SettingsSectionHead } from './settings-section-head';
import { OrgReadOnlyNotice, OrgSettingsFieldset } from './org-settings-readonly';
import { TaxNotificationMandateBlock } from './tax-notification-mandate-block';

/**
 * Steuerangaben der Organisation: offizieller Name, Steuernummer und
 * USt-IdNr. Sie stehen im DSFinV-K-Export (Stamm_Abschluss) — für die
 * Cloud-TSE in Deutschland braucht es Steuernummer oder USt-IdNr. und die
 * Anschrift (Reiter „Kontakt“).
 */
export function OrganizationTaxSection() {
  const t = useTranslations('settings.organizationTax');
  const apiErrorMessage = useApiErrorMessage();
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const organization = currentOrganization?.organization;
  const settings = (organization?.settings ?? {}) as OrganizationSettings;
  const isSwiss = (organization?.country ?? '').toUpperCase() === 'CH';
  const isGermany = (organization?.country ?? '').toUpperCase() === 'DE';
  const save = useUpdateCurrentOrganizationSettings();
  const { isAdmin } = usePermissions();

  const initial = {
    legalName: settings.legalName ?? '',
    taxNumber: settings.taxNumber ?? '',
    taxState: settings.taxState ?? '',
    vatId: settings.vatId ?? '',
    wIdNr: settings.wIdNr ?? '',
  };
  const [values, setValues] = useState(initial);
  const [touched, setTouched] = useState(false);

  // Nach dem Speichern (oder Organisationswechsel) die Werte aus dem Store übernehmen.
  useEffect(() => {
    setValues({
      legalName: settings.legalName ?? '',
      taxNumber: settings.taxNumber ?? '',
      taxState: settings.taxState ?? '',
      vatId: settings.vatId ?? '',
      wIdNr: settings.wIdNr ?? '',
    });
    setTouched(false);
  }, [organization?.id, settings.legalName, settings.taxNumber, settings.taxState, settings.vatId, settings.wIdNr]);

  if (!currentOrganization || !organization) return null;

  const parsedTax = parseGermanTaxNumber(values.taxNumber, values.taxState || null);
  const federal = (taxNumberDigits(values.taxNumber)?.length ?? 0) === 13 && parsedTax.valid;
  const vatError = !isValidVatId(values.vatId, organization.country)
    ? t(isSwiss ? 'vatIdInvalidCh' : 'vatIdInvalid')
    : null;
  const taxError = !values.taxNumber.trim()
    ? null
    : isGermany
      ? parsedTax.problem === 'format'
        ? t('taxNumberInvalid')
        : null
      : !isValidTaxNumber(values.taxNumber)
        ? t('taxNumberInvalid')
        : null;
  const stateError = isGermany && parsedTax.problem === 'state_mismatch' ? t('taxStateMismatch') : null;
  const stateMissing = isGermany && parsedTax.problem === 'state_required';
  const wIdNrError = values.wIdNr.trim() && !isValidWIdNr(values.wIdNr) ? t('wIdNrInvalid') : null;
  const dirty =
    values.legalName.trim() !== initial.legalName.trim() ||
    values.taxNumber.trim() !== initial.taxNumber.trim() ||
    values.taxState !== initial.taxState ||
    normalizeWIdNr(values.wIdNr) !== normalizeWIdNr(initial.wIdNr) ||
    normalizeVatId(values.vatId, organization.country) !== normalizeVatId(initial.vatId, organization.country);
  const missing = missingMasterData(settings, organization.country);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (vatError || taxError || stateError || wIdNrError) return;
    save.mutate(
      {
        legalName: values.legalName.trim(),
        taxNumber: values.taxNumber.trim(),
        vatId: normalizeVatId(values.vatId, organization.country),
        ...(isGermany
          ? {
              taxState: federal ? parsedTax.state : values.taxState || null,
              wIdNr: normalizeWIdNr(values.wIdNr),
            }
          : {}),
      },
      {
        onSuccess: () => toast.success(t('saved')),
        onError: (error) => toast.error(apiErrorMessage(error, t('saveFailed'))),
      },
    );
  };

  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setValues((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <div className="app-card" data-testid="settings-tax">
      <SettingsSectionHead icon="landmark" title={t('title')} description={t('description')} />
      {!isAdmin && <OrgReadOnlyNotice />}

      {isGermany && (
        <div style={{ marginBottom: 16 }}>
          <Banner
            tone={missing.length > 0 && organization.tse?.integrationEnabled ? 'warn' : 'info'}
            icon={<Icon name="info" />}
          >
            {t('tseHint')}
          </Banner>
        </div>
      )}

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }} noValidate>
        <OrgSettingsFieldset disabled={!isAdmin}>
        <div className="auth-field">
          <label className="auth-field__label" htmlFor="tax-legal-name">{t('legalName')}</label>
          <input
            id="tax-legal-name"
            className="input"
            value={values.legalName}
            maxLength={200}
            placeholder={organization.name}
            onChange={set('legalName')}
          />
          <span className="auth-field__hint">{t('legalNameHint')}</span>
        </div>

        <div className="tax-grid">
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-number">{t('taxNumber')}</label>
            <input
              id="tax-number"
              className={`input${touched && taxError ? ' input--error' : ''}`}
              value={values.taxNumber}
              maxLength={30}
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('taxNumberPlaceholder')}
              onChange={set('taxNumber')}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!taxError}
            />
            {touched && taxError && <span className="auth-field__error" role="alert">{taxError}</span>}
          </div>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-vat-id">{t(isSwiss ? 'vatIdCh' : 'vatId')}</label>
            <input
              id="tax-vat-id"
              className={`input${touched && vatError ? ' input--error' : ''}`}
              value={values.vatId}
              maxLength={20}
              autoComplete="off"
              autoCapitalize="characters"
              placeholder={t(isSwiss ? 'vatIdPlaceholderCh' : 'vatIdPlaceholder')}
              onChange={set('vatId')}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!vatError}
            />
            {touched && vatError && <span className="auth-field__error" role="alert">{vatError}</span>}
          </div>
        </div>
        <p className="auth-field__hint" style={{ margin: '-8px 0 0' }}>{isGermany ? t('taxNumberHint') : t('eitherHint')}</p>

        {isGermany && (
          <div className="tax-grid">
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="tax-state">{t('taxState')}</label>
              {federal ? (
                <div className="input" style={{ display: 'flex', alignItems: 'center' }} data-testid="settings-tax-state-derived">
                  {parsedTax.state ? GERMAN_STATES[parsedTax.state] : '–'}
                </div>
              ) : (
                <select
                  id="tax-state"
                  className={`input${(touched && stateError) || stateMissing ? ' input--error' : ''}`}
                  value={values.taxState}
                  onChange={set('taxState')}
                  aria-invalid={!!stateError}
                  data-testid="settings-tax-state"
                >
                  <option value="">{t('taxStatePlaceholder')}</option>
                  {GERMAN_STATE_CODES.map((code) => (
                    <option key={code} value={code}>
                      {GERMAN_STATES[code]}
                    </option>
                  ))}
                </select>
              )}
              {stateError ? (
                <span className="auth-field__error" role="alert">{stateError}</span>
              ) : stateMissing ? (
                <span className="auth-field__hint">{t('taxStateRequired')}</span>
              ) : parsedTax.federal ? (
                <span className="auth-field__hint" data-testid="settings-tax-elster">
                  {t('taxElster', { number: parsedTax.federal, office: parsedTax.taxOffice ?? '–' })}
                </span>
              ) : null}
            </div>
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="tax-wid">{t('wIdNr')}</label>
              <input
                id="tax-wid"
                className={`input${touched && wIdNrError ? ' input--error' : ''}`}
                value={values.wIdNr}
                maxLength={20}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder={t('wIdNrPlaceholder')}
                onChange={set('wIdNr')}
                onBlur={() => setTouched(true)}
                aria-invalid={touched && !!wIdNrError}
                data-testid="settings-tax-wid"
              />
              {touched && wIdNrError ? (
                <span className="auth-field__error" role="alert">{wIdNrError}</span>
              ) : (
                <span className="auth-field__hint">{t('wIdNrHint')}</span>
              )}
            </div>
          </div>
        )}
        </OrgSettingsFieldset>

        {isAdmin && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 12, borderTop: '1px solid color-mix(in oklab, var(--ink) 6%, transparent)' }}>
            <button type="submit" className="btn btn--primary" disabled={!dirty || save.isPending} data-testid="settings-tax-save">
              {save.isPending ? t('saving') : t('save')}
            </button>
          </div>
        )}
      </form>

      {isGermany && <TaxNotificationMandateBlock organizationId={organization.id} canEdit={isAdmin} />}
    </div>
  );
}
