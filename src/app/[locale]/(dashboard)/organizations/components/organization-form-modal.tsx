'use client';

import { useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { useAdminUpdateOrganization, useCreateOrganization } from '@/hooks/use-organizations';
import { useDeployment } from '@/components/providers/setup-provider';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import type { Organization } from '@/types';
import { CURRENCIES, LOCALES, TIMEZONES, allowedCurrencies, currencyLabel, defaultCurrency } from '@/config/org-options';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { CountrySelect } from '@/components/shared/country-select';

// Schema als Factory, damit die Fehlermeldung ueber next-intl lokalisiert
// werden kann — die Felder selbst sind ausserhalb der Komponente definiert,
// bevor t() zur Verfuegung steht.
function createOrganizationSchema(t: (key: string) => string) {
  return z.object({
    name: z.string().min(1, t('form.nameRequired')).max(100),
    // Nur beim Anlegen Pflicht; ändern geht über „Land und Bargeld“.
    country: z.string(),
    settings: z.object({
      currency: z.string(),
      timezone: z.string(),
      locale: z.string(),
    }),
    billingMode: z.enum(['prepaid', 'invoice']),
    eventPriceOverride: z.string().optional(),
    // Leer = Standard der Plattform (INVOICE_DAYS_UNTIL_DUE).
    invoiceDaysUntilDue: z
      .string()
      .optional()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 90), t('form.invoiceDaysUntilDueInvalid')),
    prioritySupport: z.boolean(),
    // Leer = Standard der Installation, 0 = unbegrenzt.
    memberLimit: z
      .string()
      .optional()
      .refine((v) => !v || /^\d+$/.test(v), t('form.memberLimitInvalid')),
    // Bedienungen (Kassenprofile): leer = Standard, 0 = unbegrenzt.
    waiterLimit: z
      .string()
      .optional()
      .refine((v) => !v || /^\d+$/.test(v), t('form.memberLimitInvalid')),
  });
}

type OrganizationFormData = z.infer<ReturnType<typeof createOrganizationSchema>>;

interface OrganizationFormModalProps {
  isOpen: boolean;
  organization?: Organization | null;
  onClose: () => void;
}

export function OrganizationFormModal({ isOpen, organization, onClose }: OrganizationFormModalProps) {
  const t = useTranslations('organizations');
  const uiLocale = useLocale();
  const tCommon = useTranslations('common');
  const isEditing = !!organization;
  const deployment = useDeployment();
  const defaultMemberLimit = deployment.limits?.membersPerOrganization ?? 10;
  const defaultWaiterLimit = deployment.limits?.waitersPerOrganization ?? 200;

  const createOrganization = useCreateOrganization();
  const updateOrganization = useAdminUpdateOrganization();

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setValue,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<OrganizationFormData>({
    resolver: zodResolver(createOrganizationSchema(t)),
    defaultValues: {
      name: '',
      country: '',
      settings: { currency: 'EUR', timezone: 'Europe/Berlin', locale: 'de-DE' },
      billingMode: 'prepaid',
      eventPriceOverride: '',
      invoiceDaysUntilDue: '',
      prioritySupport: false,
      memberLimit: '',
      waiterLimit: '',
    },
  });
  const billingMode = watch('billingMode');
  const country = watch('country');
  const currency = watch('settings.currency');

  // Die Währung folgt dem Land: nur zulässige Werte zur Auswahl. Beim Bearbeiten
  // bleibt die bisherige Währung sichtbar, falls sie nicht (mehr) zulässig ist,
  // damit sie nicht unbemerkt umgestellt wird.
  const allowed = allowedCurrencies(country);
  const currencyOptions = CURRENCIES.filter(
    (o) => allowed.includes(o.value) || (isEditing && o.value === organization?.settings?.currency),
  );

  useEffect(() => {
    if (isEditing) return;
    // Anlegen: Währung nur anzeigen, sie ist die des Landes.
    setValue('settings.currency', defaultCurrency(country));
  }, [country, isEditing, setValue]);

  useEffect(() => {
    if (organization) {
      reset({
        name: organization.name,
        country: organization.country ?? '',
        settings: {
          currency: organization.settings?.currency || 'EUR',
          timezone: organization.settings?.timezone || 'Europe/Berlin',
          locale: organization.settings?.locale || 'de-DE',
        },
        billingMode: organization.billingMode ?? 'prepaid',
        eventPriceOverride:
          typeof organization.eventPriceOverride === 'number' ? String(organization.eventPriceOverride) : '',
        invoiceDaysUntilDue:
          typeof organization.invoiceDaysUntilDue === 'number' ? String(organization.invoiceDaysUntilDue) : '',
        prioritySupport: organization.prioritySupport ?? false,
        memberLimit: typeof organization.memberLimit === 'number' ? String(organization.memberLimit) : '',
        waiterLimit: typeof organization.waiterLimit === 'number' ? String(organization.waiterLimit) : '',
      });
    } else {
      reset({
        name: '',
        country: '',
        settings: { currency: 'EUR', timezone: 'Europe/Berlin', locale: 'de-DE' },
        billingMode: 'prepaid',
        eventPriceOverride: '',
        invoiceDaysUntilDue: '',
        prioritySupport: false,
        memberLimit: '',
        waiterLimit: '',
      });
    }
  }, [organization, reset]);

  const onSubmit = async (data: OrganizationFormData) => {
    try {
      if (isEditing && organization) {
        const parsedPrice = parseFloat(String(data.eventPriceOverride ?? '').replace(',', '.'));
        const eventPriceOverride =
          data.eventPriceOverride && Number.isFinite(parsedPrice) ? Math.round(parsedPrice * 100) / 100 : null;
        const invoiceDaysUntilDue = data.invoiceDaysUntilDue ? Number(data.invoiceDaysUntilDue) : null;
        await updateOrganization.mutateAsync({
          id: organization.id,
          data: {
            name: data.name,
            settings: data.settings,
            // Nur senden, wenn der Wert bekannt war oder bewusst geaendert
            // wurde — ein fehlender Wert soll nicht unbemerkt mit der
            // Vorauswahl des Formulars ueberschrieben werden.
            ...(organization.billingMode || dirtyFields.billingMode ? { billingMode: data.billingMode } : {}),
            eventPriceOverride,
            // Nur mitschicken, wo es eine Rolle spielt oder schon gesetzt war.
            ...(data.billingMode === 'invoice' || organization.invoiceDaysUntilDue != null
              ? { invoiceDaysUntilDue }
              : {}),
            prioritySupport: data.prioritySupport,
            // Leer heisst "Standard" und wird als null gespeichert, damit ein
            // spaeter geaenderter Standard wieder greift.
            memberLimit: data.memberLimit ? Number(data.memberLimit) : null,
            waiterLimit: data.waiterLimit ? Number(data.waiterLimit) : null,
          },
        });
      } else {
        await createOrganization.mutateAsync({ name: data.name, country: data.country, settings: data.settings });
      }
      onClose();
    } catch {
      // Error is handled by the mutation
    }
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="modal__overlay" style={{ display: 'flex' }} onClick={(e) => e.target === e.currentTarget && handleClose()}>
      <div className="modal__panel modal__panel--md">
        <div className="modal__head">
          <h2 className="modal__title">
            {isEditing ? t('actions.edit') : t('create')}
          </h2>
          <DialogCloseButton onClick={handleClose} />
        </div>

        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="auth-field">
              <span>{t('form.name')} <span className="auth-field__req">*</span></span>
              <input
                type="text"
                className={`input${errors.name ? ' input--error' : ''}`}
                placeholder={t('form.namePlaceholder')}
                {...register('name')}
              />
              {errors.name && (
                <span style={{ fontSize: 12, color: 'var(--red, var(--danger))' }}>{errors.name.message}</span>
              )}
            </label>

            {!isEditing && (
              <label className="auth-field">
                <span>{t('form.country')} <span className="auth-field__req">*</span></span>
                <Controller
                  control={control}
                  name="country"
                  render={({ field }) => <CountrySelect value={field.value} onChange={field.onChange} />}
                />
              </label>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <label className="auth-field">
                <span>{t('form.currency')}</span>
                <Controller
                  control={control}
                  name="settings.currency"
                  render={({ field }) => (
                    <select
                      className="select"
                      value={field.value}
                      onChange={field.onChange}
                      disabled={!isEditing || currencyOptions.length <= 1}
                    >
                      {(isEditing ? currencyOptions : CURRENCIES.filter((o) => o.value === currency)).map((o) => (
                        <option key={o.value} value={o.value}>{currencyLabel(o, uiLocale)}</option>
                      ))}
                    </select>
                  )}
                />
              </label>

              <label className="auth-field">
                <span>{t('form.locale')}</span>
                <select className="select" {...register('settings.locale')}>
                  {LOCALES.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="auth-field">
              <span>{t('form.timezone')}</span>
              <select className="select" {...register('settings.timezone')}>
                {TIMEZONES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>

            {isEditing && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, paddingTop: 6, borderTop: '1px solid color-mix(in oklab, var(--ink) 8%, transparent)' }}>
                <label className="auth-field">
                  <span>{t('form.billingMode')}</span>
                  <select className="select" {...register('billingMode')}>
                    <option value="prepaid">{t('form.billingModeOptions.prepaid')}</option>
                    <option value="invoice">{t('form.billingModeOptions.invoice')}</option>
                  </select>
                </label>

                <label className="auth-field">
                  <span>{t('form.eventPriceOverride')}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    className="input"
                    placeholder={t('form.eventPriceOverrideHint')}
                    {...register('eventPriceOverride')}
                  />
                </label>

                {billingMode === 'invoice' && (
                  <label className="auth-field" style={{ gridColumn: '1 / -1' }}>
                    <span>{t('form.invoiceDaysUntilDue')}</span>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max="90"
                      inputMode="numeric"
                      className="input"
                      placeholder={t('form.invoiceDaysUntilDueHint')}
                      {...register('invoiceDaysUntilDue')}
                    />
                    {errors.invoiceDaysUntilDue && (
                      <span role="alert" className="auth-field__error">{errors.invoiceDaysUntilDue.message}</span>
                    )}
                  </label>
                )}

                <label className="auth-field" style={{ gridColumn: '1 / -1' }}>
                  <span>{t('form.memberLimit')}</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    inputMode="numeric"
                    className="input"
                    placeholder={t('form.memberLimitHint', { limit: defaultMemberLimit })}
                    aria-describedby="org-member-limit-hint"
                    {...register('memberLimit')}
                  />
                  <span id="org-member-limit-hint" style={{ fontSize: 12, color: 'var(--mute)' }}>
                    {t('form.memberLimitHint', { limit: defaultMemberLimit })}
                  </span>
                  {errors.memberLimit && (
                    <span role="alert" className="auth-field__error">{errors.memberLimit.message}</span>
                  )}
                </label>

                <label className="auth-field" style={{ gridColumn: '1 / -1' }}>
                  <span>{t('form.waiterLimit')}</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    inputMode="numeric"
                    className="input"
                    placeholder={t('form.waiterLimitHint', { limit: defaultWaiterLimit })}
                    aria-describedby="org-waiter-limit-hint"
                    data-testid="org-waiter-limit"
                    {...register('waiterLimit')}
                  />
                  <span id="org-waiter-limit-hint" style={{ fontSize: 12, color: 'var(--mute)' }}>
                    {t('form.waiterLimitHint', { limit: defaultWaiterLimit })}
                  </span>
                  {errors.waiterLimit && (
                    <span role="alert" className="auth-field__error">{errors.waiterLimit.message}</span>
                  )}
                </label>

                {/* Spannt ueber beide Rasterspalten — die Zeile traegt ihren
                    eigenen Rahmen und wirkt halbbreit wie ein Bruchstueck. */}
                <div style={{ gridColumn: '1 / -1' }}>
                  <Controller
                    name="prioritySupport"
                    control={control}
                    render={({ field }) => (
                      <SettingToggle
                        label={t('form.prioritySupport')}
                        hint={t('form.prioritySupportHint')}
                        checked={!!field.value}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button type="button" className="btn btn--ghost" onClick={handleClose} disabled={isSubmitting}>
              {tCommon('cancel')}
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={isSubmitting || (!isEditing && !watch('country'))}
            >
              {isSubmitting ? tCommon('saving') : (isEditing ? tCommon('save') : tCommon('create'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
