'use client';

import { useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import {
  useCreateDiscountVoucher,
  useUpdateDiscountVoucher,
} from '@/hooks/use-discount-vouchers';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import type { DiscountVoucher } from '@/types/discount-voucher';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { PriceInput } from '@/components/shared/price-input';
import { useOrgCurrency } from '@/hooks/use-org-currency';

// Als Factory, damit die Meldungen ueber next-intl uebersetzt werden —
// ausserhalb der Komponente gibt es noch kein t().
function createVoucherSchema(t: (key: string) => string) {
  return z
    .object({
      name: z.string().min(1, t('nameRequired')).max(255),
      description: z.string().optional(),
      type: z.enum(['fixed', 'manual']),
      amount: z.coerce.number<number>().min(0).optional(),
      isActive: z.boolean(),
      allowMultiplePerOrder: z.boolean(),
      sortOrder: z.coerce.number<number>().min(0).optional(),
    })
    .refine((data) => data.type !== 'fixed' || (data.amount !== undefined && data.amount > 0), {
      message: t('amountRequired'),
      path: ['amount'],
    });
}

type VoucherFormData = z.infer<ReturnType<typeof createVoucherSchema>>;

interface DiscountFormModalProps {
  isOpen: boolean;
  organizationId: string;
  voucher?: DiscountVoucher | null;
  onClose: () => void;
}

export function DiscountFormModal({ isOpen, organizationId, voucher, onClose }: DiscountFormModalProps) {
  const t = useTranslations('discounts');
  const { currency } = useOrgCurrency();
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const validationSchema = useMemo(() => createVoucherSchema(tValidation), [tValidation]);
  const isEditing = !!voucher;

  const createVoucher = useCreateDiscountVoucher(organizationId);
  const updateVoucher = useUpdateDiscountVoucher(organizationId);

  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<VoucherFormData>({
    resolver: zodResolver(validationSchema),
    defaultValues: {
      name: '',
      description: '',
      type: 'fixed',
      amount: 0,
      isActive: true,
      allowMultiplePerOrder: false,
      sortOrder: 0,
    },
  });

  const type = watch('type');

  useEffect(() => {
    if (voucher) {
      reset({
        name: voucher.name,
        description: voucher.description || '',
        type: voucher.type,
        amount: Number(voucher.amount ?? 0),
        isActive: voucher.isActive,
        allowMultiplePerOrder: voucher.allowMultiplePerOrder,
        sortOrder: voucher.sortOrder,
      });
    } else {
      reset({ name: '', description: '', type: 'fixed', amount: 0, isActive: true, allowMultiplePerOrder: false, sortOrder: 0 });
    }
  }, [voucher, reset]);

  const onSubmit = async (data: VoucherFormData) => {
    const payload = {
      name: data.name,
      description: data.description || undefined,
      type: data.type,
      amount: data.type === 'fixed' ? data.amount : undefined,
      isActive: data.isActive,
      allowMultiplePerOrder: data.allowMultiplePerOrder,
      sortOrder: data.sortOrder,
    };

    try {
      if (isEditing && voucher) {
        await updateVoucher.mutateAsync({ id: voucher.id, data: payload });
      } else {
        await createVoucher.mutateAsync(payload);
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
            {/* Name */}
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

            {/* Description */}
            <Controller
              name="description"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.description')}</span>
                  <input type="text" placeholder={t('form.descriptionPlaceholder')} {...field} />
                </label>
              )}
            />

            {/* Type */}
            <Controller
              name="type"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.type')} <span className="auth-field__req">*</span></span>
                  <select className="select" value={field.value} onChange={field.onChange} onBlur={field.onBlur}>
                    <option value="fixed">{t('types.fixed')}</option>
                    <option value="manual">{t('types.manual')}</option>
                  </select>
                  <span className="auth-field__hint">
                    {type === 'fixed' ? t('form.typeFixedHint') : t('form.typeManualHint')}
                  </span>
                </label>
              )}
            />

            {/* Amount (fixed only) */}
            {type === 'fixed' && (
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
            )}

            {/* Nur noch Abstandshuelle — den Rahmen bringt jede Zeile selbst mit. */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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

              <Controller
                name="allowMultiplePerOrder"
                control={control}
                render={({ field }) => (
                  <SettingToggle
                    label={t('form.allowMultiple')}
                    hint={t('form.allowMultipleHint')}
                    checked={!!field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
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
