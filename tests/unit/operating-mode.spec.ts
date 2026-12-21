import { expect, test } from '@playwright/test';

import type { CustomerCartPayload } from '@/hooks/use-customer-display-broadcast';

import {
  canCompleteOrder,
  canSwitchTo,
  certificateAvailable,
  countryNoticeKind,
  countryRequired,
  customerDisplayShowsPrices,
  dashboardNoticeKind,
  effectiveOrderingMode,
  getOperatingMode,
  itemsInProduction,
  operatingModeDocsUrl,
  operatingModeLabelValue,
  operatingModeOption,
  operatingModeOptions,
  operatingModeSwitchError,
  rankByMode,
  resolveEventOperatingMode,
  resolveOperatingMode,
  selfHostedTseDocsUrl,
  stripCartPrices,
  tableCloseState,
  widestOperatingMode,
  withOperatingMode,
  type OperatingMode,
  type OperatingModeOrg,
  type OperatingModeUnavailableReason,
} from '@/lib/operating-mode';
import de from '@/messages/de.json';
import en from '@/messages/en.json';

/*
 * Betriebsarten „Nur Bons“ (orders_only), „Bargeldlos“ (cashless) und
 * „Alle Funktionen“ (full): Regeln wie in der API, Matrix über Land,
 * Betriebsart und TSE (den Bestand gibt es seit 2026-12-19 nicht mehr); dazu Kasse („Abgeholt“, „Tisch
 * abschließen“), Kundenanzeige ohne Preise und die Auswertung.
 */

type Status = 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled';
const item = (status: Status, productionStationId: string | null = null, quantity = 1) => ({
  status,
  productionStationId,
  quantity,
});

const COUNTRIES = ['DE', 'AT', 'CH', 'FR'] as const;
const MODES: OperatingMode[] = ['orders_only', 'cashless', 'full'];

/** Erwartung wie in der API (contract): Bargeld nur in `full`, in DE nur mit TSE. */
function expectedCash(country: string, mode: OperatingMode, tse: boolean): boolean {
  return mode === 'full' && (country !== 'DE' || tse);
}

test.describe('operating mode matrix (country × mode × TSE)', () => {
  for (const country of COUNTRIES) {
    for (const mode of MODES) {
      for (const tseActive of [false, true]) {
        test(`${country} ${mode}${tseActive ? ' TSE' : ''}`, () => {
          const org: OperatingModeOrg = { country, operatingMode: mode, tseActive };
          const view = resolveOperatingMode(org);
          const cash = expectedCash(country, mode, tseActive);

          expect(view.mode).toBe(mode);
          expect(view.cashAllowed).toBe(cash);
          expect(view.pricesVisible).toBe(mode !== 'orders_only');
          expect(view.paymentsEnabled).toBe(mode !== 'orders_only');
          expect(view.ordersOnly).toBe(mode === 'orders_only');
          expect(view.cashBlockedWithoutTse).toBe(mode === 'full' && !cash);

          // Wählbar: alle drei, seit 2026-11-19 auch `full` in DE ohne TSE.
          expect(operatingModeOption(org, 'orders_only').available).toBe(true);
          expect(operatingModeOption(org, 'cashless').available).toBe(true);
          expect(operatingModeOption(org, 'full')).toEqual({
            mode: 'full',
            available: true,
            unavailableReason: null,
          });

          // Wechsel: nur auf eine andere Betriebsart (kein Bestand mehr zu bestätigen).
          for (const target of MODES) {
            expect(canSwitchTo(org, target)).toBe(target !== mode);
          }

          // Bescheinigung in DE, solange kein Bargeld möglich ist.
          expect(certificateAvailable(org)).toBe(country === 'DE' && !cash);
          expect(dashboardNoticeKind(org)).toBeNull();
          expect(countryRequired(org)).toBe(false);
          expect(operatingModeLabelValue(org)).toBe(mode);
        });
      }
    }
  }
});

test.describe('operating mode', () => {
  test('without a valid value full applies', () => {
    expect(getOperatingMode(undefined)).toBe('full');
    expect(getOperatingMode({})).toBe('full');
    expect(getOperatingMode({ operatingMode: 'order_only' })).toBe('full');
    expect(getOperatingMode({ operatingMode: 'ORDERS_ONLY' })).toBe('full');
    expect(getOperatingMode({ operatingMode: 'orders_only' })).toBe('orders_only');
  });

  test('values from the API win over the fallback rule', () => {
    const org: OperatingModeOrg = { country: 'DE', operatingMode: 'full' };
    expect(resolveOperatingMode(org).cashAllowed).toBe(false);
    expect(resolveOperatingMode({ ...org, cashAllowed: true }).cashAllowed).toBe(true);
    expect(resolveOperatingMode({ ...org, pricesVisible: false }).pricesVisible).toBe(false);
  });

  test('no organization yet: no cash, prices visible, no hint', () => {
    const view = resolveOperatingMode(undefined);
    expect(view.cashAllowed).toBe(false);
    expect(view.pricesVisible).toBe(true);
    expect(view.cashBlockedWithoutTse).toBe(false);
    expect(dashboardNoticeKind(undefined)).toBeNull();
  });

  test('without a country nothing can be chosen and admins are asked for it', () => {
    const noCountry: OperatingModeOrg = { country: null, operatingMode: 'full' };
    expect(operatingModeOptions(noCountry).map((o) => o.unavailableReason)).toEqual([
      'country_required',
      'country_required',
      'country_required',
    ]);
    expect(canSwitchTo(noCountry, 'cashless')).toBe(false);
    // Der Dialog „Land festlegen“ fragt, das Dashboard zeigt keinen Hinweis mehr.
    expect(countryRequired(noCountry)).toBe(true);
    expect(countryRequired({ ...noCountry, country: '  ' })).toBe(true);
    expect(countryRequired(undefined)).toBe(false);
    expect(dashboardNoticeKind(noCountry)).toBeNull();
    // Bis dahin wie im Ausland (wie die API).
    expect(resolveOperatingMode(noCountry).cashAllowed).toBe(true);
    expect(countryNoticeKind(noCountry)).toBeNull();
  });

  test('a leftover legacy flag from an older API changes nothing', () => {
    const org = { country: 'DE', operatingMode: 'full', operatingModeLegacy: true } as OperatingModeOrg;
    expect(resolveOperatingMode(org).cashAllowed).toBe(false);
    expect(operatingModeLabelValue(org)).toBe('full');
    expect(canSwitchTo(org, 'full')).toBe(false);
  });

  test('options from the API are used in fixed order', () => {
    const org: OperatingModeOrg = { country: 'DE', operatingMode: 'cashless' };
    const options = operatingModeOptions(org, [
      { mode: 'full', available: true, unavailableReason: null },
      { mode: 'orders_only', available: false, unavailableReason: 'country_required' },
    ]);
    expect(options.map((o) => o.mode)).toEqual(['orders_only', 'cashless', 'full']);
    expect(options[0].available).toBe(false);
    expect(options[1].available).toBe(true);
    expect(options[2].available).toBe(true);
  });

  test('country notices', () => {
    expect(countryNoticeKind({ country: 'de' })).toBe('de');
    expect(countryNoticeKind({ country: 'AT' })).toBe('at');
    expect(countryNoticeKind({ country: 'CH' })).toBe('ch');
    expect(countryNoticeKind({ country: 'IT' })).toBe('other');
  });

  test('"Tickets only" always sends (tab), never checks out immediately', () => {
    expect(effectiveOrderingMode('immediate', true)).toBe('tab');
    expect(effectiveOrderingMode(undefined, true)).toBe('tab');
    expect(effectiveOrderingMode(undefined, false)).toBe('immediate');
    expect(effectiveOrderingMode('tab', false)).toBe('tab');
    expect(effectiveOrderingMode('immediate', false)).toBe('immediate');
  });

  test('docs link per language', () => {
    expect(operatingModeDocsUrl('de')).toBe('https://docs.openeos.de/betriebsarten');
    expect(operatingModeDocsUrl('en')).toBe('https://docs.openeos.de/en/betriebsarten');
  });
});

test.describe('"Picked up" and "Close table"', () => {
  test('items still at a station block closing; items without a station do not', () => {
    const items = [item('pending'), item('preparing', 's1', 2), item('ready', 's1'), item('cancelled', 's1')];
    expect(itemsInProduction(items)).toHaveLength(1);
    expect(canCompleteOrder({ status: 'in_progress', items })).toBe(false);
    expect(canCompleteOrder({ status: 'open', items: [item('pending'), item('ready', 's1')] })).toBe(true);
    expect(canCompleteOrder({ status: 'completed', items: [] })).toBe(false);
    expect(canCompleteOrder({ status: 'cancelled', items: [] })).toBe(false);
  });

  test('closing a table takes all open orders, or none while something is cooking', () => {
    const ready = { id: 'o1', status: 'ready', items: [item('ready', 's1')] };
    const drinks = { id: 'o2', status: 'open', items: [item('pending')] };
    const cooking = { id: 'o3', status: 'in_progress', items: [item('preparing', 's1', 3)] };
    const done = { id: 'o4', status: 'completed', items: [] };

    expect(tableCloseState([ready, drinks, done])).toEqual({ orderIds: ['o1', 'o2'], canClose: true, blocked: 0 });
    expect(tableCloseState([ready, cooking])).toEqual({ orderIds: ['o1', 'o3'], canClose: false, blocked: 3 });
    expect(tableCloseState([])).toEqual({ orderIds: [], canClose: false, blocked: 0 });
  });
});

test.describe('switch by support', () => {
  const de: OperatingModeOrg = { country: 'DE', operatingMode: 'cashless' };

  test('needs another selectable mode and a reason of at least 5 characters', () => {
    expect(operatingModeSwitchError(de, 'cashless', 'Antrag vom 01.11.')).toBe('unchanged');
    // Seit 2026-11-19 auch ohne TSE wählbar (Bargeld bleibt gesperrt).
    expect(operatingModeSwitchError(de, 'full', 'Antrag vom 01.11.')).toBeNull();
    expect(operatingModeSwitchError({ ...de, country: null }, 'full', 'Antrag vom 01.11.')).toBe('unavailable');
    expect(operatingModeSwitchError({ ...de, tseActive: true }, 'full', 'TSE ist aktiv')).toBeNull();
    expect(operatingModeSwitchError(de, 'orders_only', '  abc  ')).toBe('reasonTooShort');
    expect(operatingModeSwitchError(de, 'orders_only', 'x'.repeat(501))).toBe('reasonTooLong');
    expect(operatingModeSwitchError(de, 'orders_only', 'Antrag per E-Mail')).toBeNull();
  });

  test('"All features" again is unchanged (no legacy status to confirm)', () => {
    const at: OperatingModeOrg = { country: 'AT', operatingMode: 'full' };
    expect(operatingModeSwitchError(at, 'full', 'Bestätigt am Telefon')).toBe('unchanged');
  });
});

test.describe('customer display without money', () => {
  const cart: CustomerCartPayload = {
    status: 'active',
    items: [
      { id: 'a', name: 'Bratwurst', quantity: 2, unitPrice: 3.5, lineTotal: 7, options: [], pfandAmount: 0, isRefill: false },
      { id: 'b', name: 'Bier', quantity: 1, unitPrice: 4, lineTotal: 4, options: [], pfandAmount: 2, isRefill: false },
    ],
    totals: { subtotal: 11, discount: 1, pfand: 2, payable: 12 },
    vouchers: [{ name: 'Helfer', amount: 1 }],
    updatedAt: 1,
  };

  test('the POS sends items and quantities but no amounts', () => {
    const stripped = stripCartPrices(cart);
    expect(stripped.hidePrices).toBe(true);
    expect(stripped.items.map((i) => [i.name, i.quantity])).toEqual([
      ['Bratwurst', 2],
      ['Bier', 1],
    ]);
    expect(stripped.items.every((i) => i.unitPrice === 0 && i.lineTotal === 0 && i.pfandAmount === 0)).toBe(true);
    expect(stripped.totals).toEqual({ subtotal: 0, discount: 0, pfand: 0, payable: 0 });
    expect(stripped.vouchers).toEqual([{ name: 'Helfer', amount: 0 }]);
    // Original bleibt unverändert
    expect(cart.totals.payable).toBe(12);
  });

  test('prices only outside "Tickets only" and only for carts with prices', () => {
    expect(customerDisplayShowsPrices({ operatingMode: 'full' }, cart)).toBe(true);
    expect(customerDisplayShowsPrices({ operatingMode: 'cashless' }, cart)).toBe(true);
    expect(customerDisplayShowsPrices(undefined, null)).toBe(true);
    expect(customerDisplayShowsPrices({ operatingMode: 'orders_only' }, cart)).toBe(false);
    // Wert der API gewinnt
    expect(customerDisplayShowsPrices({ operatingMode: 'full', pricesVisible: false }, cart)).toBe(false);
    expect(customerDisplayShowsPrices({ operatingMode: 'full' }, { hidePrices: true })).toBe(false);
  });
});

test.describe('reports and dashboard without revenue', () => {
  const rows = [
    { name: 'Steak', qty: 2, amount: 30 },
    { name: 'Bier', qty: 10, amount: 40 },
    { name: 'Wasser', qty: 10, amount: 20 },
  ];

  test('"Tickets only" ranks by quantity, the other modes by revenue', () => {
    const qty = (r: (typeof rows)[number]) => r.qty;
    const amount = (r: (typeof rows)[number]) => r.amount;
    expect(rankByMode(rows, true, qty, amount).map((r) => r.name)).toEqual(['Bier', 'Wasser', 'Steak']);
    expect(rankByMode(rows, false, qty, amount).map((r) => r.name)).toEqual(['Bier', 'Steak', 'Wasser']);
    expect(rows[0].name).toBe('Steak');
  });
});

test.describe('„Alle Funktionen“ in Deutschland ohne TSE', () => {
  test('the only unavailable reason left has a label; the TSE reasons are gone', () => {
    const reasons: OperatingModeUnavailableReason[] = ['country_required'];
    for (const messages of [de, en]) {
      const labels = messages.operatingMode.availability as Record<string, string>;
      for (const reason of reasons) expect(labels[reason], reason).toBeTruthy();
      for (const gone of ['tse_required', 'tse_coming_soon', 'paid_event_required']) expect(labels[gone]).toBeUndefined();
      expect(messages.operatingMode.tseBadge.comingSoon).toBeTruthy();
      // „Alle Funktionen (Bestand)“ ist weg; nur der Verlauf kennt den Namen noch.
      expect((messages.operatingMode as Record<string, unknown>).legacy).toBeUndefined();
      expect(messages.operatingMode.names.full_legacy).toBeTruthy();
      expect(messages.operatingMode.countryDialog.title).toBeTruthy();
      expect(messages.operatingMode.countryNotice.de.textComingSoon).toBeTruthy();
    }
  });

  test('full is selectable without TSE, cash stays blocked and the certificate stays', () => {
    const org: OperatingModeOrg = { country: 'DE', operatingMode: 'cashless', tseActive: false };
    expect(canSwitchTo(org, 'full')).toBe(true);
    const full: OperatingModeOrg = { ...org, operatingMode: 'full' };
    const view = resolveOperatingMode(full);
    expect(view.cashAllowed).toBe(false);
    expect(view.cashBlockedWithoutTse).toBe(true);
    expect(certificateAvailable(full)).toBe(true);
    expect(certificateAvailable({ ...full, tseActive: true })).toBe(false);
    // Hinweis in den Einstellungen: Bargeld kommt mit der Cloud-TSE, kein „Bald verfügbar“.
    expect(de.operatingMode.section.cashBlocked.title).toBe('Bargeld kommt mit der Cloud-TSE');
    expect(de.operatingMode.fullDeHint).toContain('Bar (Test)');
  });

  test('self-hosted: cash without TSE allowed by the operator gets a persistent dashboard warning', () => {
    const org: OperatingModeOrg = {
      country: 'DE',
      operatingMode: 'full',
      tseActive: false,
      cashAllowed: true,
      cashWithoutTseByOperator: true,
    };
    const view = resolveOperatingMode(org);
    expect(view.cashAllowed).toBe(true);
    expect(view.cashBlockedWithoutTse).toBe(false);
    expect(view.cashWithoutTseByOperator).toBe(true);
    expect(dashboardNoticeKind(org)).toBe('cash_without_tse');
    // Ohne Freigabe: Bargeld gesperrt, kein Warnhinweis.
    const blocked = { ...org, cashAllowed: false, cashWithoutTseByOperator: false };
    expect(resolveOperatingMode(blocked).cashBlockedWithoutTse).toBe(true);
    expect(resolveOperatingMode(blocked).cashWithoutTseByOperator).toBe(false);
    expect(dashboardNoticeKind(blocked)).toBeNull();
    // Ältere API ohne das Feld: kein Warnhinweis.
    expect(resolveOperatingMode({ country: 'DE', operatingMode: 'full' }).cashWithoutTseByOperator).toBe(false);
    // Ohne Land fragt der Dialog, nicht das Dashboard.
    expect(dashboardNoticeKind({ ...org, country: null })).toBeNull();
  });

  test('self-hosted docs link and wording without the OpenEOS cloud TSE upsell', () => {
    expect(selfHostedTseDocsUrl('de')).toBe(
      'https://docs.openeos.de/selbst-betreiben/gehostet-oder-selbst#bargeld-und-tse',
    );
    expect(selfHostedTseDocsUrl('en')).toBe(
      'https://docs.openeos.de/en/selbst-betreiben/gehostet-oder-selbst#bargeld-und-tse',
    );
    for (const messages of [de, en]) {
      const om = messages.operatingMode;
      for (const text of [
        om.countryDialog.onceSelfHosted,
        om.countryNotice.de.textSelfHosted,
        om.section.cashBlocked.textSelfHosted,
        om.fullDeHintSelfHosted,
        om.cashWithoutTse.text,
      ]) {
        expect(text).toBeTruthy();
        expect(text).not.toMatch(/Integrationen|Integrations/);
      }
      expect(om.cashWithoutTse.text).toContain('§ 146a AO');
      expect(om.cashWithoutTse.text).toContain('ALLOW_CASH_WITHOUT_TSE');
    }
    // Gehostet: die Cloud-TSE kommt mit dem Kauf und hat einen eigenen
    // Eintrag in der Seitenleiste — nicht mehr „unter Integrationen“.
    expect(de.operatingMode.countryNotice.de.text).toContain('(Seitenleiste → „Cloud-TSE“)');
    for (const messages of [de, en]) {
      expect(messages.operatingMode.countryNotice.de.text).not.toMatch(/Integrationen|Integrations/);
    }
    expect(de.operatingMode.cashWithoutTse.noTaxAdvice).toBe('Das ist keine Steuerberatung.');
  });
});

test.describe('operating mode per event', () => {
  const org = (operatingMode: OperatingMode, extra: OperatingModeOrg = {}): OperatingModeOrg => ({
    country: 'DE',
    tseActive: false,
    operatingMode,
    ...extra,
  });

  test('the event wins over the organization default in both directions', () => {
    for (const orgMode of MODES) {
      for (const eventMode of MODES) {
        for (const tseActive of [false, true]) {
          const view = resolveEventOperatingMode(org(orgMode, { tseActive }), { operatingMode: eventMode });
          expect(view.mode).toBe(eventMode);
          expect(view.cashAllowed).toBe(expectedCash('DE', eventMode, tseActive));
          expect(view.ordersOnly).toBe(eventMode === 'orders_only');
        }
      }
    }
  });

  test('derived values of the organization never leak into an event with another mode', () => {
    const full = org('full', { tseActive: true, cashAllowed: true, tokensAllowed: true, pricesVisible: true });
    expect(resolveEventOperatingMode(full, { operatingMode: 'cashless' }).cashAllowed).toBe(false);
    expect(resolveEventOperatingMode(full, { operatingMode: 'orders_only' }).pricesVisible).toBe(false);
    expect(withOperatingMode(full, 'cashless')).toEqual({ country: 'DE', tseActive: true, operatingMode: 'cashless' });
    expect(withOperatingMode(full, 'full')).toBe(full);
  });

  test('values of the API win, without a mode the default applies', () => {
    const view = { country: 'DE', operatingMode: 'full', tseActive: true, cashAllowed: true };
    expect(resolveEventOperatingMode(org('cashless'), { operatingMode: 'full', operatingModeView: view }).cashAllowed).toBe(true);
    expect(resolveEventOperatingMode(org('cashless'), {}).mode).toBe('cashless');
    expect(resolveEventOperatingMode(org('cashless'), null).mode).toBe('cashless');
    // Ohne Organisation nie Bargeld.
    expect(resolveEventOperatingMode(null, { operatingMode: 'full' }).cashAllowed).toBe(false);
  });

  test('menus use the widest mode of default and events', () => {
    expect(widestOperatingMode(org('orders_only'), [{ operatingMode: 'cashless' }]).mode).toBe('cashless');
    expect(widestOperatingMode(org('full'), [{ operatingMode: 'orders_only' }]).mode).toBe('full');
    expect(widestOperatingMode(org('orders_only'), [{ operatingMode: 'orders_only' }]).ordersOnly).toBe(true);
    expect(widestOperatingMode(org('cashless'), undefined).mode).toBe('cashless');
    // Auch die freieste Betriebsart gibt in Deutschland ohne TSE kein Bargeld frei.
    expect(widestOperatingMode(org('cashless'), [{ operatingMode: 'full' }]).cashAllowed).toBe(false);
  });

  test('German and English have the same texts for the event', () => {
    expect(Object.keys(de.events.form.mode).sort()).toEqual(Object.keys(en.events.form.mode).sort());
    for (const reason of ['EVENT_MODE_LOCKED_REAL_ORDERS', 'EVENT_MODE_LOCKED_ENDED', 'EVENT_MODE_ADMIN_ONLY'] as const) {
      expect(de.apiErrors[reason]).toBeTruthy();
      expect(en.apiErrors[reason]).toBeTruthy();
    }
  });
});
