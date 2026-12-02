'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@openeos/ui';

import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ModalPanel } from '@/components/shared/modal-panel';
import type { DemoEventCreateResult } from '@/types/event';

import '@/styles/demo-event.css';

interface Props {
  result: DemoEventCreateResult;
  onClose: () => void;
  /** Zur Anleitung (Veranstaltungsseite); fehlt, wenn man schon dort ist. */
  onOpenGuide?: () => void;
}

/**
 * Nach dem Anlegen: was drin ist, ob sie schon läuft, und die PINs der
 * Bedienungen — die gibt es nur jetzt.
 */
export function DemoEventCreatedDialog({ result, onClose, onOpenGuide }: Props) {
  const t = useTranslations('demoEvent.created');
  const { event, counts, waiters } = result;

  return (
    <div className="modal__overlay" onClick={onClose}>
      <ModalPanel titleId="demo-created-title" className="modal__panel--md">
        <div className="modal__head">
          <h2 id="demo-created-title">{result.created ? t('title') : t('existingTitle')}</h2>
          <DialogCloseButton onClick={onClose} />
        </div>
        <div className="modal__body demo-created">
          <p>
            {t('intro', {
              name: event.name,
              products: counts.products,
              tables: counts.tables,
              orders: counts.orders,
            })}
          </p>
          <p className={`demo-created__state${result.started ? '' : ' is-paused'}`}>
            <Icon name={result.started ? 'check' : 'info'} size={16} />
            <span>{result.started ? t('started') : t('notStarted')}</span>
          </p>

          {waiters.length > 0 && (
            <div className="demo-created__pins">
              <h3>{t('pinsTitle')}</h3>
              <ul>
                {waiters.map((waiter) => (
                  <li key={waiter.id}>
                    <span>{waiter.shortName || waiter.name}</span>
                    <code data-testid="demo-pin">{waiter.pin}</code>
                  </li>
                ))}
              </ul>
              <p className="demo-created__hint">{t('pinsHint')}</p>
            </div>
          )}
          <p className="demo-created__hint">{t('safe')}</p>
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {t('close')}
          </button>
          {onOpenGuide && (
            <button type="button" className="btn btn--primary" onClick={onOpenGuide}>
              {t('toGuide')}
            </button>
          )}
        </div>
      </ModalPanel>
    </div>
  );
}
