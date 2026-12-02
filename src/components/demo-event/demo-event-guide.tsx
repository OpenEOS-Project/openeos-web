'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import { ChefHat, ClipboardList, LayoutGrid, MonitorSmartphone, Smartphone, TrendingUp, UserRound } from 'lucide-react';

import { Link } from '@/i18n/routing';
import { ModalPanel } from '@/components/shared/modal-panel';
import { toast } from '@/components/shared/toast';
import { useDeleteDemoEvent } from '@/hooks/use-demo-event';
import { useActiveEvent, useSetTestMode } from '@/hooks/use-events';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { DEMO_LINKS, demoDaysLeft, recallDemoPins, type DemoWaiterPin } from '@/lib/demo-event';
import { shopUrlForEvent } from '@/lib/shop-url';
import type { Event } from '@/types/event';

import { DemoBadge } from './demo-badge';
import { DEMO_GUIDE_ANCHOR } from './demo-event-button';

import '@/styles/demo-event.css';

interface Props {
  event: Event;
  organizationId: string;
  /** „Als Vorlage nutzen“: eigene Veranstaltung mit der Karte der Demo anlegen. */
  onUseAsTemplate?: () => void;
  /** Kompakt (Dashboard): ohne Aufräumen-Zeile. */
  compact?: boolean;
}

/**
 * „So probierst du es aus“: die Wege durch die Demo, alle über bestehende
 * Seiten — Kasse koppeln, als Bedienung anmelden, Küchenanzeige, Bestellen
 * per Handy, Tische, Helferplan und Statistik. Dazu Starten (falls eine
 * andere Veranstaltung lief), Löschen und „Als Vorlage nutzen“.
 */
export function DemoEventGuide({ event, organizationId, onUseAsTemplate, compact = false }: Props) {
  const t = useTranslations('demoEvent.guide');
  const apiErrorMessage = useApiErrorMessage();
  const [pins, setPins] = useState<DemoWaiterPin[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  const { data: activeEvent } = useActiveEvent(organizationId);
  const setTestMode = useSetTestMode();
  const deleteDemo = useDeleteDemoEvent();

  // sessionStorage gibt es erst im Browser.
  useEffect(() => {
    setPins(recallDemoPins(event.id));
  }, [event.id]);

  const running = event.status === 'test';
  const otherRunning = activeEvent && activeEvent.id !== event.id ? activeEvent : null;
  const daysLeft = demoDaysLeft(event.createdAt);
  const shopUrl = shopUrlForEvent(event.id);

  const start = async () => {
    setConfirmStart(false);
    try {
      await setTestMode.mutateAsync({ organizationId, id: event.id });
      toast.success(t('startedToast'));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  };

  const remove = async () => {
    try {
      await deleteDemo.mutateAsync({ organizationId, eventId: event.id });
      setConfirmDelete(false);
      toast.success(t('deleted'));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  };

  return (
    <section className="app-card demo-guide" id={DEMO_GUIDE_ANCHOR} aria-labelledby="demo-guide-title">
      <div className="app-card__head">
        <div>
          <h2 className="app-card__title" id="demo-guide-title">
            {t('title')} <DemoBadge />
          </h2>
          <p className="app-card__sub">
            {t('subtitle', { name: event.name })}
            {daysLeft !== null && <> {t('autoDelete', { days: daysLeft })}</>}
          </p>
        </div>
      </div>

      {!running && (
        <div className="demo-guide__paused" role="status">
          <span>{otherRunning ? t('pausedOther', { name: otherRunning.name }) : t('paused')}</span>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={setTestMode.isPending}
            onClick={() => (otherRunning ? setConfirmStart(true) : void start())}
          >
            {t('start')}
          </button>
        </div>
      )}

      <ol className="demo-guide__steps">
        <li className="demo-guide__step">
          <MonitorSmartphone size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.pos.title')}</h3>
            <p>{t('steps.pos.text')}</p>
            <div className="demo-guide__actions">
              <Link className="btn btn--primary btn--sm" href={DEMO_LINKS.pairPos as never} target="_blank" rel="noopener noreferrer">
                {t('steps.pos.action')}
              </Link>
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.devices as never}>
                {t('steps.pos.devices')}
              </Link>
            </div>
          </div>
        </li>

        <li className="demo-guide__step">
          <UserRound size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.waiters.title')}</h3>
            <p>{t('steps.waiters.text')}</p>
            {pins.length > 0 ? (
              <ul className="demo-guide__pins">
                {pins.map((pin) => (
                  <li key={pin.name}>
                    <span>{pin.shortName || pin.name}</span>
                    <code>{pin.pin}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="demo-guide__muted">{t('steps.waiters.noPins')}</p>
            )}
            <div className="demo-guide__actions">
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.waiters as never}>
                {t('steps.waiters.action')}
              </Link>
            </div>
          </div>
        </li>

        <li className="demo-guide__step">
          <ChefHat size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.kitchen.title')}</h3>
            <p>{t('steps.kitchen.text')}</p>
            <div className="demo-guide__actions">
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.pairDisplay as never} target="_blank" rel="noopener noreferrer">
                {t('steps.kitchen.action')}
              </Link>
            </div>
          </div>
        </li>

        <li className="demo-guide__step demo-guide__step--qr">
          <Smartphone size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.phone.title')}</h3>
            <p>{t('steps.phone.text')}</p>
            <div className="demo-guide__actions">
              <a className="btn btn--ghost btn--sm" href={shopUrl} target="_blank" rel="noopener noreferrer">
                {t('steps.phone.action')}
              </a>
            </div>
          </div>
          <div className="demo-guide__qr" aria-label={t('steps.phone.qrLabel')} role="img">
            <QRCodeSVG value={shopUrl} size={96} marginSize={1} />
          </div>
        </li>

        <li className="demo-guide__step">
          <LayoutGrid size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.tables.title')}</h3>
            <p>{t('steps.tables.text')}</p>
            <div className="demo-guide__actions">
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.tables as never}>
                {t('steps.tables.tables')}
              </Link>
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.shifts as never}>
                <ClipboardList size={14} aria-hidden />
                {t('steps.tables.shifts')}
              </Link>
            </div>
          </div>
        </li>

        <li className="demo-guide__step">
          <TrendingUp size={20} aria-hidden className="demo-guide__icon" />
          <div>
            <h3>{t('steps.stats.title')}</h3>
            <p>{t('steps.stats.text')}</p>
            <div className="demo-guide__actions">
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.dashboard as never}>
                {t('steps.stats.dashboard')}
              </Link>
              <Link className="btn btn--ghost btn--sm" href={DEMO_LINKS.reports as never}>
                {t('steps.stats.reports')}
              </Link>
            </div>
          </div>
        </li>
      </ol>

      {!compact && (
        <div className="demo-guide__foot">
          <p>{t('foot')}</p>
          <div className="demo-guide__actions">
            {onUseAsTemplate && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={onUseAsTemplate}>
                {t('template')}
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--sm demo-guide__delete" onClick={() => setConfirmDelete(true)}>
              {t('delete')}
            </button>
          </div>
        </div>
      )}

      {confirmStart && otherRunning && (
        <div className="modal__overlay" onClick={() => setConfirmStart(false)}>
          <ModalPanel titleId="demo-start-title" className="modal__panel--sm">
            <div className="modal__head">
              <h2 id="demo-start-title">{t('startConfirm.title')}</h2>
            </div>
            <div className="modal__body">
              <p>{t('startConfirm.message', { name: otherRunning.name })}</p>
            </div>
            <div className="modal__foot">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmStart(false)}>
                {t('startConfirm.cancel')}
              </button>
              <button type="button" className="btn btn--primary" onClick={() => void start()}>
                {t('startConfirm.confirm')}
              </button>
            </div>
          </ModalPanel>
        </div>
      )}

      {confirmDelete && (
        <div className="modal__overlay" onClick={() => setConfirmDelete(false)}>
          <ModalPanel titleId="demo-delete-title" className="modal__panel--sm">
            <div className="modal__head">
              <h2 id="demo-delete-title">{t('deleteConfirm.title')}</h2>
            </div>
            <div className="modal__body">
              <p>{t('deleteConfirm.message', { name: event.name })}</p>
            </div>
            <div className="modal__foot">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmDelete(false)}>
                {t('startConfirm.cancel')}
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => void remove()}
                disabled={deleteDemo.isPending}
              >
                {t('deleteConfirm.confirm')}
              </button>
            </div>
          </ModalPanel>
        </div>
      )}
    </section>
  );
}
