'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Banner, Icon } from '@openeos/ui';

import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ModalPanel } from '@/components/shared/modal-panel';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useSavePromoCampaign } from '@/hooks/use-promo';
import type { PromoCampaign } from '@/lib/promo';

interface PromoCampaignFormDialogProps {
  /** `null`: neue Aktion. */
  campaign: PromoCampaign | null;
  onClose: () => void;
}

/** Aktion anlegen oder ändern. Der Code ist nach der ersten Einlösung fest. */
export function PromoCampaignFormDialog({ campaign, onClose }: PromoCampaignFormDialogProps) {
  const t = useTranslations('admin.promo.form');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const save = useSavePromoCampaign();
  const [values, setValues] = useState({
    name: campaign?.name ?? '',
    partnerName: campaign?.partnerName ?? '',
    code: campaign?.code ?? '',
    percent: campaign ? String(campaign.percent) : '',
    durationMonths: String(campaign?.durationMonths ?? 12),
    redeemableUntil: campaign?.redeemableUntil ?? '',
    maxRedemptions: campaign?.maxRedemptions ? String(campaign.maxRedemptions) : '',
  });
  const [newCustomersOnly, setNewCustomersOnly] = useState(campaign?.newCustomersOnly ?? true);
  const [isActive, setIsActive] = useState(campaign?.isActive ?? true);
  const pending = save.isPending;
  const codeLocked = (campaign?.redemptions ?? 0) > 0;
  const close = pending ? () => {} : onClose;

  useEffect(() => {
    if (pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pending, onClose]);

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        id: campaign?.id,
        data: {
          name: values.name.trim(),
          partnerName: values.partnerName.trim(),
          code: codeLocked ? undefined : values.code.trim() || undefined,
          percent: Number(values.percent),
          durationMonths: Number(values.durationMonths),
          redeemableUntil: values.redeemableUntil || null,
          maxRedemptions: values.maxRedemptions ? Number(values.maxRedemptions) : null,
          newCustomersOnly,
          isActive,
        },
      },
      {
        onSuccess: () => {
          toast.success(campaign ? t('updated') : t('created'));
          onClose();
        },
      },
    );
  };

  const field = (
    key: keyof typeof values,
    input: React.InputHTMLAttributes<HTMLInputElement>,
    hint?: string,
  ) => (
    <label className="auth-field">
      <span>
        {t(key)} {input.required && <span className="auth-field__req">*</span>}
      </span>
      <input
        disabled={pending}
        {...input}
        name={key}
        value={values[key]}
        onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
      />
      {hint && <span className="auth-field__hint">{hint}</span>}
    </label>
  );

  return (
    <div className="modal__overlay" onClick={close}>
      <ModalPanel titleId="promo-form-title" className="modal__panel--md">
        <div className="modal__head">
          <h2 id="promo-form-title">{campaign ? t('editTitle') : t('createTitle')}</h2>
          <DialogCloseButton onClick={close} />
        </div>
        <form onSubmit={onSubmit}>
          <div className="modal__body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {save.isError && (
                <Banner tone="danger" icon={<Icon name="alert" />}>
                  {apiErrorMessage(save.error, tCommon('error'))}
                </Banner>
              )}
              {field('name', { required: true, minLength: 2, maxLength: 120, autoFocus: !campaign }, t('nameHint'))}
              {field('partnerName', { required: true, minLength: 2, maxLength: 120 }, t('partnerNameHint'))}
              {field('percent', { type: 'number', required: true, min: 1, max: 100, step: 1 })}
              {field('durationMonths', { type: 'number', required: true, min: 1, max: 60, step: 1 })}
              {field(
                'code',
                {
                  minLength: 8,
                  maxLength: 40,
                  pattern: '[A-Za-z0-9][A-Za-z0-9\\-]*[A-Za-z0-9]',
                  title: t('codePattern'),
                  autoComplete: 'off',
                  spellCheck: false,
                  required: !!campaign,
                  disabled: pending || codeLocked,
                },
                codeLocked ? t('codeLocked') : campaign ? t('codePattern') : t('codeHint'),
              )}
              {field('redeemableUntil', { type: 'date' }, t('redeemableUntilHint'))}
              {field('maxRedemptions', { type: 'number', min: 1, max: 1000000, step: 1 }, t('maxRedemptionsHint'))}
              <SettingToggle
                label={t('newCustomersOnly')}
                hint={t('newCustomersOnlyHint')}
                checked={newCustomersOnly}
                onChange={setNewCustomersOnly}
                disabled={pending}
              />
              <SettingToggle
                label={t('isActive')}
                hint={t('isActiveHint')}
                checked={isActive}
                onChange={setIsActive}
                disabled={pending}
              />
            </div>
          </div>
          <div className="modal__foot">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={pending}>
              {tCommon('cancel')}
            </button>
            <button type="submit" className="btn btn--primary" disabled={pending}>
              {campaign ? t('submitEdit') : t('submitCreate')}
            </button>
          </div>
        </form>
      </ModalPanel>
    </div>
  );
}
