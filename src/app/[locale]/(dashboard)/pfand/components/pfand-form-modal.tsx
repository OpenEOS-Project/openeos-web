'use client';

import { useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { useCreatePfandType, useUpdatePfandType } from '@/hooks/use-pfand-types';
import { useOrganization } from '@/hooks/use-organizations';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import type { PfandType } from '@/types/pfand';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { PriceInput } from '@/components/shared/price-input';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { defaultPfandVatRateFor, pfandVatRateOptions, type TaxRateOption } from '@/lib/tax-rates';

/** Beschriftung im Pfandformular: 0 % heißt dort immer „nicht steuerbar“. */
function pfandLabelKey(labelKey: TaxRateOption['labelKey']): 'standard' | 'reduced' | 'zero' {
  return labelKey === 'zeroNotTaxable' ? 'zero' : labelKey;
}

/**
 * Steuersätze für Pfand: die Sätze des Landes der Organisation
 * (`pfandVatRateOptions`, wie die API sie prüft). Pfand gehört zum Entgelt
 * und trägt den Satz der Ware, für die es gilt. Ein Satz je Pfandart —
 * Pfand für Waren mit anderem Satz bekommt eine eigene Pfandart.
 */

// Als Factory, damit die Meldungen ueber next-intl uebersetzt werden —
// ausserhalb der Komponente gibt es noch kein t().
function createPfandSchema(t: (key: string) => string, allowedRates: number[]) {
  return z.object({
    name: z.string().min(1, t('nameRequired')).max(255),
    amount: z.coerce.number<number>().min(0, t('amountNotNegative')),
    vatRate: z.coerce.number<number>().refine((rate) => allowedRates.includes(rate)),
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
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const isEditing = !!pfandType;
  const { formatNumber } = useLocaleFormat();

  // Ohne Umsatzsteuer (Kleinunternehmer, Standard) wirkt der Satz nicht:
  // sichtbar, aber gesperrt — wie der Steuersatz im Produktformular.
  const { data: organization } = useOrganization(organizationId);
  const vatExempt = organization?.settings?.vatExempt !== false;
  const country = organization?.country ?? organization?.settings?.address?.country ?? undefined;
  const defaultVatRate = defaultPfandVatRateFor(country);
  // Ein gespeicherter Satz, den das Land nicht (mehr) führt, bleibt wählbar,
  // damit das Formular ihn nicht still ändert.
  const storedRate = pfandType?.vatRate == null ? null : Number(pfandType.vatRate);
  const vatRateOptions = useMemo(() => {
    const options = pfandVatRateOptions(country);
    return storedRate !== null && !options.some((o) => o.rate === storedRate)
      ? [...options, { rate: storedRate, labelKey: null }]
      : options;
  }, [country, storedRate]);
  const validationSchema = useMemo(
    () => createPfandSchema(tValidation, vatRateOptions.map((o) => o.rate)),
    [tValidation, vatRateOptions],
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
        vatRate: Number(pfandType.vatRate ?? defaultVatRate),
        isActive: pfandType.isActive,
        sortOrder: pfandType.sortOrder,
      });
    } else {
      reset({ name: '', amount: 0, vatRate: defaultVatRate, isActive: true, sortOrder: 0 });
    }
  }, [pfandType, reset, defaultVatRate]);

  const onSubmit = async (data: PfandFormData) => {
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
                  <span>{t('form.amount')} <span className="auth-field__req">*</span></span>
                  <PriceInput
                    value={field.value ?? 0}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    invalid={!!errors.amount}
                  />
                  {errors.amount && <span role="alert" className="auth-field__error">{errors.amount.message}</span>}
                </label>
              )}
            />

            <Controller
              name="vatRate"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.vatRate')}</span>
                  <select
                    className="select"
                    value={String(field.value ?? defaultVatRate)}
                    disabled={vatExempt}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                    onBlur={field.onBlur}
                  >
                    {vatRateOptions.map((option) => (
                      <option key={option.rate} value={option.rate}>
                        {option.labelKey === null
                          ? `${formatNumber(option.rate)} %`
                          : t(`form.vatRateOptions.${pfandLabelKey(option.labelKey)}`, { rate: option.rate })}
                      </option>
                    ))}
                  </select>
                  <p className="auth-field__hint" style={{ margin: '4px 0 0' }}>
                    {vatExempt ? t('form.vatRateExemptHint') : t('form.vatRateHint')}
                  </p>
                </label>
              )}
            />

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
            <button type="submit" className="btn btn--primary" disabled={isSubmitting}>
              {isSubmitting ? tCommon('saving') : isEditing ? tCommon('save') : tCommon('create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
