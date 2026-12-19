'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, ShoppingBag, Wifi, WifiOff } from 'lucide-react';
import { useDeviceStore, useDeviceHydration } from '@/stores/device-store';
import { useDeviceSocket } from '@/hooks/use-device-socket';
import { useDisplayAppearance } from '@/hooks/use-display-appearance';
import { deviceApi } from '@/lib/api-client';
import { useFormatPrice } from '@/hooks/use-format-price';
import { customerDisplayShowsPrices } from '@/lib/operating-mode';
import { OpenEosAttribution } from '@/components/shared/openeos-attribution';
import type { CustomerCartPayload } from '@/hooks/use-customer-display-broadcast';

interface PosCartUpdatedEvent extends CustomerCartPayload {
  posDeviceId: string;
}

const THANK_YOU_DURATION_MS = 6000;

export default function DeviceCustomerDisplayPage() {
  const t = useTranslations('device.customer');
  const formatCurrency = useFormatPrice();
  const itemsScrollRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const hasHydrated = useDeviceHydration();

  const {
    deviceId,
    deviceToken,
    status,
    settings: deviceSettings,
  } = useDeviceStore();

  const posDeviceId = deviceSettings?.posDeviceId as string | undefined;

  const [cart, setCart] = useState<PosCartUpdatedEvent | null>(null);
  const design = useDisplayAppearance();

  // Redirect unverified devices to the pairing screen
  useEffect(() => {
    if (!hasHydrated) return;
    if (!deviceId || !deviceToken || status !== 'verified') {
      router.replace('/device/display');
    }
  }, [hasHydrated, deviceId, deviceToken, status, router]);

  const { data: orgData } = useQuery({
    queryKey: ['device-organization'],
    queryFn: () => deviceApi.getOrganization(),
    enabled: hasHydrated && status === 'verified',
  });

  const refreshDeviceStatus = useCallback(() => {
    useDeviceStore.getState().checkStatus();
  }, []);

  const handleDeviceStatusChanged = useCallback((data: unknown) => {
    const payload = data as { status?: string };
    if (payload?.status === 'blocked') {
      router.replace('/device/display');
      return;
    }
    refreshDeviceStatus();
  }, [router, refreshDeviceStatus]);

  const handleCartUpdated = useCallback((data: unknown) => {
    const payload = data as PosCartUpdatedEvent;
    if (!payload?.posDeviceId) return;
    setCart((prev) => {
      // Keep the thank-you screen visible until its timer clears it;
      // the POS sends an empty "active" cart right after checkout.
      if (
        prev?.status === 'completed' &&
        payload.status === 'active' &&
        payload.items.length === 0
      ) {
        return prev;
      }
      return payload;
    });
  }, []);

  /* Der Server meldet `connected`, sobald er das Gerät angemeldet hat. Ein
     `watchPosCart` direkt nach dem Socket-`connect` kam davor an und wurde
     mit „Not a device connection“ abgewiesen — die Anzeige blieb leer. */
  const [serverReady, setServerReady] = useState(0);
  const handleServerConnected = useCallback(() => setServerReady((n) => n + 1), []);

  /* Wechsel der Betriebsart: Organisation neu laden (Preise an/aus). */
  const queryClient = useQueryClient();
  const handleOrganizationUpdated = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['device-organization'] });
  }, [queryClient]);

  const socketEvents = useMemo(() => ({
    connected: handleServerConnected,
    organizationSettingsUpdated: handleOrganizationUpdated,
    posCartUpdated: handleCartUpdated,
    deviceSettingsUpdated: refreshDeviceStatus,
    deviceConfigUpdated: refreshDeviceStatus,
    deviceStatusChanged: handleDeviceStatusChanged,
  }), [handleServerConnected, handleOrganizationUpdated, handleCartUpdated, refreshDeviceStatus, handleDeviceStatusChanged]);

  const { socket, isConnected } = useDeviceSocket({ on: socketEvents });

  // Subscribe to the paired POS device's live cart
  useEffect(() => {
    if (!socket || !isConnected || !posDeviceId || !serverReady) return;
    socket.emit('watchPosCart', { posDeviceId });
    return () => {
      socket.emit('unwatchPosCart', { posDeviceId });
    };
  }, [socket, isConnected, posDeviceId, serverReady]);

  // Drop stale carts from a previously paired POS device
  useEffect(() => {
    setCart((prev) => (prev && prev.posDeviceId !== posDeviceId ? null : prev));
  }, [posDeviceId]);

  // Thank-you screen auto-dismiss
  useEffect(() => {
    if (cart?.status !== 'completed') return;
    const timer = setTimeout(() => setCart(null), THANK_YOU_DURATION_MS);
    return () => clearTimeout(timer);
  }, [cart?.status, cart?.updatedAt]);

  /* Neue Positionen landen unten. Ab etwa acht Zeilen lagen sie hinter
     der Summe, und der Gast sah nicht, was gerade dazukam — deshalb bei
     jeder Aenderung des Warenkorbs ans Listenende. */
  const itemsSignature = cart?.items.map((i) => `${i.id}:${i.quantity}`).join('|') ?? '';
  useEffect(() => {
    const el = itemsScrollRef.current;
    if (!el || !itemsSignature) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [itemsSignature]);

  if (!hasHydrated || !deviceId || status !== 'verified') {
    return (
      <div className="flex h-screen items-center justify-center bg-secondary">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-brand-primary border-t-transparent" />
      </div>
    );
  }

  const organizationName = orgData?.data?.name;
  const hasItems = !!cart && cart.items.length > 0;
  const isCompleted = cart?.status === 'completed';
  /* „Nur Bons“: kein Geld auf der Kundenanzeige — nur Positionen und
     Mengen. Kassiert wird außerhalb von OpenEOS. */
  const showPrices = customerDisplayShowsPrices(orgData?.data, cart);

  return (
    <div className={`flex h-screen flex-col bg-secondary ${design.klasse}`}>
      {/* Header */}
      <div className="flex items-center justify-between border-b border-secondary bg-primary px-6 py-3">
        <span className="flex items-center gap-3 text-lg font-semibold text-primary">
          {design.showLogo && (
            /* Eigenes img statt next/image: die Größe hängt an der
               Schriftgröße der Anzeige, nicht an festen Maßen. */
            // eslint-disable-next-line @next/next/no-img-element
            <img src={design.logoUrl} alt="" className="display-skin__logo" />
          )}
          {design.headline || organizationName || t('title')}
        </span>
        <span className="flex items-center gap-2 text-sm text-tertiary">
          {isConnected ? (
            <>
              <Wifi className="size-4 text-success-500" />
              {t('connected')}
            </>
          ) : (
            <>
              <WifiOff className="size-4 text-error-500" />
              {t('disconnected')}
            </>
          )}
        </span>
      </div>

      {/* Body */}
      {!posDeviceId ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-md text-center">
            <p className="text-xl font-semibold text-primary">{t('noPos')}</p>
            <p className="mt-2 text-sm text-tertiary">{t('noPosHint')}</p>
          </div>
        </div>
      ) : isCompleted ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
          <div className="flex size-28 items-center justify-center rounded-full bg-success-50 ring-8 ring-success-25 dark:bg-success-950 dark:ring-success-900/30">
            <CircleCheck className="size-14 text-success-600 dark:text-success-400" />
          </div>
          <div className="text-center">
            <p className="text-4xl font-bold text-primary">{t('thankYou')}</p>
            <p className="mt-2 text-xl text-tertiary">
              {cart.kind === 'paid' && showPrices
                ? t('paidTotal', { total: formatCurrency(cart.totals.payable) })
                : t('orderPlaced')}
            </p>
            {cart.orderNumber && (
              <p className="mt-4 text-lg text-tertiary">
                {t('orderNumber')}: <span className="font-semibold text-primary">{cart.orderNumber}</span>
              </p>
            )}
          </div>
        </div>
      ) : !hasItems ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
          <div className="flex size-24 items-center justify-center rounded-full bg-brand-50 ring-8 ring-brand-25 dark:bg-brand-950 dark:ring-brand-900/30">
            <ShoppingBag className="size-12 text-brand-600 dark:text-brand-400" />
          </div>
          <div className="text-center">
            <p className="text-4xl font-bold text-primary">{design.idleText || t('welcome')}</p>
            {!design.idleText && (
              <p className="mt-2 text-xl text-tertiary">{t('welcomeSubtitle')}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b border-secondary px-6 py-4">
            <h1 className="text-2xl font-semibold text-primary">{t('yourOrder')}</h1>
          </div>

          {/* Items */}
          <div ref={itemsScrollRef} className="flex-1 overflow-y-auto px-6 py-4">
            <div className="flex flex-col gap-3">
              {cart.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-secondary bg-primary px-5 py-4"
                >
                  <div className="flex items-start gap-4">
                    <span className="min-w-10 text-2xl font-bold tabular-nums text-brand-600 dark:text-brand-400">
                      {item.quantity}x
                    </span>
                    <div>
                      <p className="text-2xl font-medium text-primary">{item.name}</p>
                      {item.options.length > 0 && (
                        <p className="mt-1 text-base text-tertiary">{item.options.join(', ')}</p>
                      )}
                      {item.isRefill && (
                        <p className="mt-1 text-base text-tertiary">{t('refill')}</p>
                      )}
                      {showPrices && item.pfandAmount > 0 && (
                        <p className="mt-1 text-base text-tertiary">
                          + {formatCurrency(item.pfandAmount * item.quantity)} {t('pfand')}
                        </p>
                      )}
                    </div>
                  </div>
                  {showPrices && (
                    <span className="text-2xl font-semibold tabular-nums text-primary">
                      {formatCurrency(item.lineTotal)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Totals — in „Nur Bons“ ohne Beträge */}
          {showPrices && (
            <div className="border-t border-secondary bg-primary px-6 py-5">
              <div className="flex flex-col gap-2">
                {(cart.totals.discount > 0 || cart.totals.pfand > 0) && (
                  <div className="flex items-center justify-between text-lg text-tertiary">
                    <span>{t('subtotal')}</span>
                    <span className="tabular-nums">{formatCurrency(cart.totals.subtotal)}</span>
                  </div>
                )}
                {cart.totals.discount > 0 && (
                  <div className="flex items-center justify-between text-lg text-success-600 dark:text-success-400">
                    <span>
                      {t('discount')}
                      {cart.vouchers.length > 0 && ` (${cart.vouchers.map((v) => v.name).join(', ')})`}
                    </span>
                    <span className="tabular-nums">-{formatCurrency(cart.totals.discount)}</span>
                  </div>
                )}
                {cart.totals.pfand > 0 && (
                  <div className="flex items-center justify-between text-lg text-tertiary">
                    <span>{t('pfand')}</span>
                    <span className="tabular-nums">{formatCurrency(cart.totals.pfand)}</span>
                  </div>
                )}
                <div className="mt-1 flex items-center justify-between border-t border-secondary pt-3">
                  <span className="text-3xl font-bold text-primary">{t('total')}</span>
                  <span className="text-4xl font-bold tabular-nums text-primary">
                    {formatCurrency(cart.totals.payable)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Kleiner Hinweis auf OpenEOS, unten rechts, in jeder Ansicht. */}
      <OpenEosAttribution className="shrink-0 px-6 pb-2 pt-1 text-right text-xs text-quaternary" />
    </div>
  );
}
