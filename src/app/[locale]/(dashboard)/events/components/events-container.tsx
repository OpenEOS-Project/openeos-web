'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import {
  useActivateEvent,
  useDeactivateEvent,
  useSetTestMode,
  useDeleteEvent,
  useEventBillingLookup,
  useEvents,
  useSyncEventPayment,
} from '@/hooks/use-events';
import { useAuthStore } from '@/stores/auth-store';
import { useDeployment } from '@/components/providers/setup-provider';
import { toast } from '@/components/shared/toast';
import { ModalPanel } from '@/components/shared/modal-panel';
import type { Event } from '@/types';
import type { DuplicateEventResult } from '@/types/event';
import type { EventBilling } from '@/types/billing';

import '@/styles/waiters.css';
import { PinRevealModal, type RevealedPin } from '../../waiters/components/pin-reveal-modal';

import { EventCheckoutDialog } from './event-checkout-dialog';
import { EventDuplicateDialog } from './event-duplicate-dialog';
import { EventFormModal } from './event-form-modal';
import { EventUnlockDialog } from './event-unlock-dialog';
import { EventsList } from './events-list';
import { DemoEventGuide } from '@/components/demo-event/demo-event-guide';
import { DEMO_GUIDE_ANCHOR } from '@/components/demo-event/demo-event-button';
import { useDemoEvent } from '@/hooks/use-demo-event';
import { isDemoEvent } from '@/lib/demo-event';
import { EndPermanentDialog, useReopenPermanent } from '@/components/events/permanent-event';

export function EventsContainer() {
  const t = useTranslations('events');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  // „Als Vorlage nutzen“: Anlegen mit der Demo als vorgewählter Vorlage.
  const [templateSourceId, setTemplateSourceId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<Event | null>(null);
  const [checkout, setCheckout] = useState<{ event: Event; billing: EventBilling } | null>(null);
  const [checkingEventId, setCheckingEventId] = useState<string | null>(null);
  const [unlockEvent, setUnlockEvent] = useState<Event | null>(null);

  const [duplicatingEvent, setDuplicatingEvent] = useState<Event | null>(null);
  const [endingPermanent, setEndingPermanent] = useState<Event | null>(null);
  const [revealed, setRevealed] = useState<{ pins: RevealedPin[]; eventName: string } | null>(null);

  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const organizationId = currentOrganization?.organizationId || '';
  const deployment = useDeployment();
  const reopenPermanent = useReopenPermanent(organizationId);

  const deleteEvent = useDeleteEvent();
  const activateEvent = useActivateEvent();
  const deactivateEvent = useDeactivateEvent();
  const setTestMode = useSetTestMode();
  const billingLookup = useEventBillingLookup();
  const syncPayment = useSyncEventPayment();

  const router = useRouter();
  const searchParams = useSearchParams();
  const paymentResult = searchParams.get('payment');
  const paidEventId = searchParams.get('eventId');
  // React ruft Effekte im Entwicklungsmodus doppelt auf. Ohne diese Sperre
  // liefe der Abgleich zweimal und der Nutzer sähe zwei Meldungen.
  const handledReturn = useRef<string | null>(null);

  useEffect(() => {
    if (!paymentResult || !organizationId) return;
    const marker = `${paymentResult}:${paidEventId ?? ''}`;
    if (handledReturn.current === marker) return;
    handledReturn.current = marker;

    // Den Rückkehr-Parameter aus der Adresszeile nehmen, damit ein Neuladen
    // die Meldung nicht wiederholt.
    router.replace('/events');

    if (paymentResult === 'cancelled') {
      toast.error(t('checkout.paymentCancelled'));
      return;
    }
    if (paymentResult !== 'success' || !paidEventId) return;

    void (async () => {
      try {
        const billing = await syncPayment.mutateAsync({ organizationId, id: paidEventId });
        if (billing.billingStatus === 'paid') {
          await activateEvent.mutateAsync({ organizationId, id: paidEventId });
          toast.success(t('checkout.success'));
        } else {
          // Der Webhook ist noch unterwegs. Die Zahlung ist dadurch nicht
          // verloren — die Veranstaltung lässt sich gleich erneut aktivieren.
          toast.error(t('checkout.paymentPending'));
        }
      } catch {
        toast.error(tErrors('generic'));
      }
    })();
  }, [paymentResult, paidEventId, organizationId, router, syncPayment, activateEvent, t, tErrors]);

  /* Direktlinks aus den Hinweisen der Cloud-TSE: ?unlock=<id> öffnet die
     Freischaltung dieser Veranstaltung, ?create=1 das Anlegen einer neuen. */
  const unlockParam = searchParams.get('unlock');
  const createParam = searchParams.get('create');
  const { data: events } = useEvents(organizationId);
  const { data: demoEvent } = useDemoEvent(organizationId);

  const showDemoGuide = () => {
    document.getElementById(DEMO_GUIDE_ANCHOR)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Direkt zur Anleitung, wenn der Link aus dem Dashboard (#demo-guide) kam.
  const scrolledToGuide = useRef(false);
  useEffect(() => {
    if (!demoEvent || scrolledToGuide.current) return;
    if (typeof window !== 'undefined' && window.location.hash === `#${DEMO_GUIDE_ANCHOR}`) {
      scrolledToGuide.current = true;
      window.setTimeout(showDemoGuide, 50);
    }
  }, [demoEvent]);

  const handleUseAsTemplate = (event: Event) => {
    setTemplateSourceId(event.id);
    setIsCreateModalOpen(true);
  };
  const handledDeepLink = useRef<string | null>(null);
  useEffect(() => {
    if (createParam === '1' && handledDeepLink.current !== 'create') {
      handledDeepLink.current = 'create';
      setIsCreateModalOpen(true);
      return;
    }
    if (!unlockParam || !events || !deployment.billingEnabled) return;
    if (handledDeepLink.current === unlockParam) return;
    handledDeepLink.current = unlockParam;
    const target = events.find((event) => event.id === unlockParam);
    if (target) setUnlockEvent(target);
  }, [unlockParam, createParam, events, deployment.billingEnabled]);

  const handleCreateClick = () => {
    setIsCreateModalOpen(true);
  };

  const handleEditClick = (event: Event) => {
    setEditingEvent(event);
  };

  const handleDeleteClick = (event: Event) => {
    setDeletingEvent(event);
  };

  const handleActivateClick = async (event: Event) => {
    if (!organizationId) return;

    /* Ohne Abrechnung gibt es nichts nachzuschlagen — der Endpunkt dahinter
       existiert dort nicht einmal (404). Ohne diesen Zweig liefe das
       Aktivieren in den catch unten und meldete einen allgemeinen Fehler,
       obwohl alles in Ordnung ist. */
    if (!deployment.billingEnabled) {
      setCheckingEventId(event.id);
      try {
        await activateEvent.mutateAsync({ organizationId, id: event.id });
      } catch {
        toast.error(tErrors('generic'));
      } finally {
        setCheckingEventId(null);
      }
      return;
    }

    setCheckingEventId(event.id);
    try {
      const billing = await billingLookup.mutateAsync({ organizationId, id: event.id });
      if (billing.billingStatus === 'paid' || billing.billingStatus === 'invoice' || billing.billingStatus === 'waived') {
        await activateEvent.mutateAsync({ organizationId, id: event.id });
      } else {
        setCheckout({ event, billing });
      }
    } catch {
      toast.error(tErrors('generic'));
    } finally {
      setCheckingEventId(null);
    }
  };

  const handleDeactivateClick = async (event: Event) => {
    if (!organizationId) return;
    try {
      await deactivateEvent.mutateAsync({ organizationId, id: event.id });
    } catch {
      // Error handled by mutation
    }
  };

  const handleSetTestModeClick = async (event: Event) => {
    if (!organizationId) return;
    try {
      await setTestMode.mutateAsync({ organizationId, id: event.id });
    } catch {
      // Error handled by mutation
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingEvent || !organizationId) return;

    try {
      await deleteEvent.mutateAsync({ organizationId, id: deletingEvent.id });
      setDeletingEvent(null);
    } catch {
      // Error is handled by the mutation
    }
  };

  const handleDuplicated = ({ event, copied, waiters, skipped }: DuplicateEventResult) => {
    setDuplicatingEvent(null);
    toast.success(
      t('duplicate.success', { name: event.name, products: copied.productsCopied, plans: copied.shiftPlans }),
    );
    if (skipped.shiftPlans) toast.error(t('duplicate.skippedShiftPlans'));
    if (skipped.waiters) toast.error(t('duplicate.skippedWaiters'));
    // Neue PINs sind nur jetzt sichtbar — wie beim Anlegen mehrerer Bedienungen.
    if (waiters.length > 0) setRevealed({ pins: waiters, eventName: event.name });
  };

  const handleModalClose = () => {
    setIsCreateModalOpen(false);
    setEditingEvent(null);
    setTemplateSourceId(null);
  };

  return (
    <>
      {demoEvent && (
        <DemoEventGuide
          event={demoEvent}
          organizationId={organizationId}
          onUseAsTemplate={() => handleUseAsTemplate(demoEvent)}
        />
      )}

      <EventsList
        onCreateClick={handleCreateClick}
        onEditClick={handleEditClick}
        onDeleteClick={handleDeleteClick}
        onDuplicateClick={setDuplicatingEvent}
        onActivateClick={handleActivateClick}
        onDeactivateClick={handleDeactivateClick}
        onSetTestModeClick={handleSetTestModeClick}
        onUnlockClick={deployment.billingEnabled ? setUnlockEvent : undefined}
        activatingEventId={checkingEventId}
        onUseAsTemplateClick={handleUseAsTemplate}
        onShowDemoGuide={showDemoGuide}
        onEndPermanentClick={setEndingPermanent}
        onReopenPermanentClick={(event) => void reopenPermanent(event)}
      />

      {endingPermanent && (
        <EndPermanentDialog
          event={endingPermanent}
          organizationId={organizationId}
          onClose={() => setEndingPermanent(null)}
        />
      )}

      {duplicatingEvent && (
        <EventDuplicateDialog
          event={duplicatingEvent}
          organizationId={organizationId}
          onClose={() => setDuplicatingEvent(null)}
          onDuplicated={handleDuplicated}
        />
      )}

      {revealed && (
        <PinRevealModal
          pins={revealed.pins}
          organizationName={currentOrganization?.organization?.name ?? ''}
          eventName={() => revealed.eventName}
          onClose={() => setRevealed(null)}
        />
      )}

      <EventUnlockDialog
        event={unlockEvent}
        organizationId={organizationId}
        onClose={() => setUnlockEvent(null)}
      />

      <EventFormModal
        isOpen={isCreateModalOpen || !!editingEvent}
        event={editingEvent}
        onClose={handleModalClose}
        initialCopySourceId={templateSourceId}
      />

      <EventCheckoutDialog
        event={checkout?.event ?? null}
        billing={checkout?.billing ?? null}
        organizationId={organizationId}
        onClose={() => setCheckout(null)}
      />

      {deletingEvent && (
        <div className="modal__overlay" onClick={() => setDeletingEvent(null)}>
          <ModalPanel titleId="event-delete-confirm-title" className="modal__panel--sm">
            <div className="modal__head">
              <h2 id="event-delete-confirm-title">{t('deleteConfirm.title')}</h2>
            </div>
            <div className="modal__body">
              <p style={{ fontSize: 14, color: 'var(--ink)', opacity: 0.7 }}>
                {isDemoEvent(deletingEvent) ? t('deleteConfirm.demoMessage') : t('deleteConfirm.message')}
              </p>
            </div>
            <div className="modal__foot">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setDeletingEvent(null)}
              >
                {tCommon('cancel')}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                style={{ background: 'var(--error, var(--danger))' }}
                onClick={handleDeleteConfirm}
                disabled={deleteEvent.isPending}
              >
                {deleteEvent.isPending ? tCommon('saving') : t('deleteConfirm.confirm')}
              </button>
            </div>
          </ModalPanel>
        </div>
      )}
    </>
  );
}
