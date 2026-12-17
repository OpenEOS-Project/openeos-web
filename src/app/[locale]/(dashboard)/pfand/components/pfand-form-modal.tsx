'use client';

import { useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Banner, Icon } from '@openeos/ui';

import { useCreatePfandType, useUpdatePfandType } from '@/hooks/use-pfand-types';
import { useOrganization } from '@/hooks/use-organizations';
import { useOrgCurrency } from '@/hooks/use-org-currency';
import { useTaxRates } from '@/hooks/use-tax-rates';
import { useOrgCapability } from '@/hooks/use-api-capability';
import { pfandQueriesTaxRates, pfandRateSetup } from '@/lib/tax-rate-options';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import type { PfandType } from '@/types/pfand';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { PriceInput } from '@/components/shared/price-input';
import { useLocaleFormat } from '@/hooks/use-locale-format';

/**
 * Steuersätze für Pfand: die Sätze der Organisation von der API
 * (`pfandRateOptions`). Pfand gehört zum Entgelt und trägt den Satz der
 * Ware, für die es gilt. Ein Satz je Pfandart — Pfand für Waren mit anderem
 * Satz bekommt eine eigene Pfandart.
 */

// Als Factory, damit die Meldungen ueber next-intl uebersetzt werden —
// ausserhalb der Komponente gibt es noch kein t(). `allowedRates: null` =
// der Satz wird nicht gesendet und deshalb nicht geprüft.
function createPfandSchema(t: (key: string) => string, allowedRates: number[] | null) {
  return z.object({
    name: z.string().min(1, t('nameRequired')).max(255),
    amount: z.coerce.number<number>().min(0, t('amountNotNegative')),
    vatRate: z
      .number()
      .optional()
      .refine((rate) => allowedRates === null || (rate !== undefined && allowedRates.includes(rate))),
    isActive: z.boolean(),
    sortOrder: z.coerce.number<number>().min(0).optional(),
  });
}

type PfandFormData = z.infer<ReturnType<typeof createPfandSchema>>;

interface PfandFormModalProps {
  isOpen: boolean;
  organizationId: string;
  pfandType?: PfandType | null;
  onClose: () => void;
}

export function PfandFormModal({ isOpen, organizationId, pfandType, onClose }: PfandFormModalProps) {
  const t = useTranslations('pfand');
  const { currency } = useOrgCurrency();
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const isEditing = !!pfandType;
  const { formatNumber } = useLocaleFormat();

  const { data: organization } = useOrganization(organizationId);
  const vatExempt = organization?.settings?.vatExempt !== false;
  // Mit der Fähigkeit `tax-rates` (src/lib/tax-rate-options.ts, pfandRateSetup):
  // Schweiz ohne Feld (Pfand trägt keine Umsatzsteuer); ohne Umsatzsteuer
  // (Kleinunternehmer, Standard) wirkt der Satz nicht: sichtbar, aber
  // gesperrt — wie der Steuersatz im Produktformular. Die API liefert
  // Kleinunternehmern nur 0 %, nicht die Sätze des Landes; das Formular
  // sendet den Satz dann nicht: beim Anlegen setzt die API den Regelsatz des
  // Landes, beim Ändern bleibt der gespeicherte. Ältere API: wie bisher.
  const capable = useOrgCapability('tax-rates');
  const { data: apiTaxRates, isError: taxRatesError } = useTaxRates(
    pfandQueriesTaxRates(capable, organization?.country, vatExempt) ? organizationId : undefined,
  );
  const storedRate = pfandType?.vatRate == null ? null : Number(pfandType.vatRate);
  const rateSetup = useMemo(
    () => pfandRateSetup({ capable, organization, vatExempt, apiRates: apiTaxRates, storedRate }),
    [capable, organization, vatExempt, apiTaxRates, storedRate],
  );
  const { showField: sendsVatRate, editable: rateEditable, sendRate, options: vatRateOptions } = rateSetup;
  const { defaultRate: defaultVatRate, unavailable: taxRatesUnavailable } = rateSetup;
  const validationSchema = useMemo(
    () => createPfandSchema(tValidation, sendRate ? vatRateOptions.map((o) => o.rate) : null),
    [tValidation, sendRate, vatRateOptions],
  );

  const createType = useCreatePfandType(organizationId);
  const updateType = useUpdatePfandType(organizationId);

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PfandFormData>({
    resolver: zodResolver(validationSchema),
    defaultValues: { name: '', amount: 0, vatRate: defaultVatRate, isActive: true, sortOrder: 0 },
  });

  useEffect(() => {
    if (pfandType) {
      reset({
        name: pfandType.name,
        amount: Number(pfandType.amount),
        vatRate: storedRate ?? defaultVatRate,
        isActive: pfandType.isActive,
        sortOrder: pfandType.sortOrder,
      });
    } else {
      reset({ name: '', amount: 0, vatRate: defaultVatRate, isActive: true, sortOrder: 0 });
    }
  }, [pfandType, reset, storedRate, defaultVatRate]);

  const onSubmit = async (formData: PfandFormData) => {
    // Mit `tax-rates` den Satz nur senden, wenn er wählbar ist (nicht CH, nicht Kleinunternehmer).
    const { vatRate, ...withoutRate } = formData;
    const data = sendRate ? { ...withoutRate, vatRate } : withoutRate;
    try {
      if (isEditing && pfandType) {
        await updateType.mutateAsync({ id: pfandType.id, data });
      } else {
        await createType.mutateAsync(data);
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
    <div className="modal__overlay" onClick={handleClose}>
      <div className="modal__panel modal__panel--md" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2>{isEditing ? t('edit') : t('create')}</h2>
          <DialogCloseButton onClick={handleClose} />
        </div>

        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {rateEditable && taxRatesError && (
              <Banner tone="danger" icon={<Icon name="alert" />}>
                {tCommon('taxRatesError')}
              </Banner>
            )}

            <Controller
              name="name"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.name')} <span className="auth-field__req">*</span></span>
                  <input type="text" placeholder={t('form.namePlaceholder')} {...field} />
                  {errors.name && <span role="alert" className="auth-field__error">{errors.name.message}</span>}
                </label>
              )}
            />

            <Controller
              name="amount"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.amount', { currency: currency.symbol })} <span className="auth-field__req">*</span></span>
                  <PriceInput
                    value={field.value ?? 0}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    invalid={!!errors.amount}
                  />
                  {/* invalid_type = unlesbare Eingabe (NaN); das meldet PriceInput selbst. */}
                  {errors.amount && errors.amount.type !== 'invalid_type' && <span role="alert" className="auth-field__error">{errors.amount.message}</span>}
                </label>
              )}
            />

            {sendsVatRate && (
            <Controller
              name="vatRate"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.vatRate')}</span>
                  <select
                    className="select"
                    value={field.value === undefined ? '' : String(field.value)}
                    disabled={!rateEditable}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                    onBlur={field.onBlur}
                  >
                    {/* Kleinunternehmer beim Anlegen: den Satz setzt die API. */}
                    {vatRateOptions.length === 0 && <option value="">{t('form.vatRateCountryDefault')}</option>}
                    {vatRateOptions.map((option) => (
                      <option key={option.rate} value={option.rate}>
                        {option.labelKey === null
                          ? `${formatNumber(option.rate)} %`
                          : t(`form.vatRateOptions.${option.labelKey}`, { rate: option.rate })}
                      </option>
                    ))}
                  </select>
                  <p className="auth-field__hint" style={{ margin: '4px 0 0' }}>
                    {vatExempt ? t('form.vatRateExemptHint') : t('form.vatRateHint')}
                  </p>
                </label>
              )}
            />
            )}

            {/* Ohne Wrapper: SettingToggle bringt seinen Rahmen selbst mit,
                der aeussere ergab einen Kasten im Kasten. */}
            <Controller
              name="isActive"
              control={control}
              render={({ field }) => (
                <SettingToggle
                  label={t('form.isActive')}
                  hint={t('form.isActiveHint')}
                  checked={!!field.value}
                  onChange={field.onChange}
                />
              )}
            />
          </div>

          <div className="modal__foot">
            <button type="button" className="btn btn--ghost" onClick={handleClose} disabled={isSubmitting}>
              {tCommon('cancel')}
            </button>
            <button type="submit" className="btn btn--primary" disabled={isSubmitting || taxRatesUnavailable}>
              {isSubmitting ? tCommon('saving') : isEditing ? tCommon('save') : tCommon('create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
