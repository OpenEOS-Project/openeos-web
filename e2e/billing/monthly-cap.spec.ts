import type { Page, Route } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';
import { EventsPage } from '../pages/events.page';

/**
 * Monatsdeckel im Kaufdialog (höchstens 149 € je Organisation und
 * Kalendermonat). Die Suite läuft gegen eine eigenständige Installation
 * ohne Abrechnung; gehosteter Betrieb und Preisauskunft werden
 * vorgetäuscht, gerechnet wird in der API (siehe deren Tests).
 */

const unique = (prefix: string) => `${prefix} ${Date.now()}`;

function billingBody(overrides: Record<string, unknown> = {}) {
  return {
    tse: { offer: null, surcharge: 0, missing: [], included: null, surchargeCharged: null },
    masterData: {
      values: {
        legalName: 'Musikverein Harmonie e.V.',
        street: 'Hauptstr. 1',
        zip: '12345',
        city: 'Musterstadt',
        taxNumber: '',
        taxState: '',
        taxNumberElster: null,
        vatId: '',
        wIdNr: '',
      },
      missing: [],
      missingWithTse: [],
      country: 'AT',
    },
    venue: null,
    pricePerDay: 25,
    days: 12,
    businessDayStartHour: 6,
    price: 300,
    monthlyCap: 149,
    months: [{ month: '2027-12', days: 12, base: 300, charged: 149 }],
    cappedPrice: 149,
    discountPercent: 0,
    discountReason: null,
    finalPrice: 149,
    onlinePaymentAvailable: true,
    eventOver: false,
    billingMode: 'prepaid',
    billingStatus: 'none',
    organizationName: 'E2E Verein',
    billingEmail: 'kasse@example.org',
    billingAddress: { name: 'Musikverein Harmonie e.V.', street: 'Hauptstr. 1', zip: '12345', city: 'Musterstadt' },
    paidAt: null,
    priceCharged: null,
    cancellation: { allowed: false, deadline: null, timezone: 'Europe/Berlin', blockedReason: 'not_paid' },
    lastCancellation: null,
    ...overrides,
  };
}

async function pretendHosted(page: Page) {
  await page.route(/\/setup\/status$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data = { ...json.data, deployment: { mode: 'saas', billingEnabled: true, multiTenant: true } };
    await route.fulfill({ response, json });
  });
}

async function openCheckout(page: Page, eventName: string, billing: Record<string, unknown>) {
  const eventsPage = new EventsPage(page);
  await eventsPage.goto();
  await eventsPage.createEvent({ name: eventName, startDate: '2027-12-01' });
  await pretendHosted(page);
  await page.route(/\/events\/[^/]+\/billing$/, (route) => route.fulfill({ json: { data: billing } }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Veranstaltungen', level: 1 })).toBeVisible();
  await eventsPage.rowAction(eventName, 'Aktivieren');
  return page.locator('.modal__panel');
}

test.describe('Monthly price cap in the checkout dialog', () => {
  test('12 days in December: 149 € with the cap per month', async ({ adminPage }) => {
    const dialog = await openCheckout(adminPage, unique('Weihnachtsmarkt'), billingBody());
    const breakdown = dialog.getByTestId('monthly-cap-breakdown').first();
    await expect(breakdown).toContainText('Dezember: 12 Tage → 149,00 € (Monatsdeckel)');
    await expect(breakdown).toContainText('Höchstens 149,00 € pro Kalendermonat');
    await expect(dialog.getByTestId('purchase-summary')).toContainText('Monatsdeckel');
    await expect(dialog.getByTestId('purchase-summary-total')).toHaveText('149,00 €');
    await expect(dialog.getByRole('button', { name: 'Kostenpflichtig buchen' })).toBeVisible();
  });

  test('cap already reached this month: unlock without payment', async ({ adminPage }) => {
    const dialog = await openCheckout(
      adminPage,
      unique('Kinderfest'),
      billingBody({
        days: 2,
        price: 50,
        months: [{ month: '2027-12', days: 2, base: 50, charged: 0 }],
        cappedPrice: 0,
        finalPrice: 0,
        onlinePaymentAvailable: false,
      })
    );
    await expect(dialog.getByTestId('monthly-cap-breakdown').first()).toContainText(
      'Dezember: 2 Tage → 0,00 € (im Monatsdeckel enthalten)'
    );
    await expect(dialog).toContainText('Im Monatsdeckel enthalten – für diese Veranstaltung ist nichts zu zahlen.');

    let checkoutCalled = false;
    await adminPage.route(/\/events\/[^/]+\/checkout$/, async (route) => {
      checkoutCalled = true;
      await route.fulfill({
        json: { data: { checkoutUrl: 'http://localhost/never', unlockedWithoutPayment: true } },
      });
    });
    await dialog.getByRole('button', { name: 'Ohne Zahlung freischalten' }).click();
    await expect(dialog).toBeHidden();
    expect(checkoutCalled).toBe(true);
  });

  test('cancel: proportional refund explained in the dialog', async ({ adminPage }) => {
    const eventsPage = new EventsPage(adminPage);
    await eventsPage.goto();
    const eventName = unique('Adventsmarkt');
    await eventsPage.createEvent({ name: eventName, startDate: '2099-12-01' });
    await pretendHosted(adminPage);
    await adminPage.route(/\/organizations\/[^/]+\/events(\?.*)?$/, async (route: Route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const json = await response.json();
      for (const event of json.data ?? []) {
        if (event.name === eventName) event.billingStatus = 'paid';
      }
      await route.fulfill({ response, json });
    });
    await adminPage.route(/\/events\/[^/]+\/billing$/, (route) =>
      route.fulfill({
        json: {
          data: billingBody({
            billingStatus: 'paid',
            paidAt: '2099-11-01T10:00:00.000Z',
            priceCharged: 149,
            cancellation: {
              allowed: true,
              deadline: '2099-11-24T00:00:00.000Z',
              timezone: 'Europe/Berlin',
              blockedReason: null,
              refund: {
                charged: 149,
                refund: 74,
                capRetained: 75,
                months: [{ month: '2099-12', retained: 75, events: ['Kinderfest'] }],
              },
            },
          }),
        },
      })
    );
    await adminPage.reload();
    await expect(adminPage.getByRole('heading', { name: 'Veranstaltungen', level: 1 })).toBeVisible();
    await eventsPage.rowAction(eventName, 'Freischaltung');
    const dialog = adminPage.getByRole('dialog');
    await expect(dialog.getByTestId('unlock-deadline')).toContainText('74,00 € zurück; 75,00 € bleiben');
    await dialog.getByRole('button', { name: 'Freischaltung stornieren' }).click();
    await expect(dialog.getByTestId('unlock-cancel-amount')).toHaveText('74,00 €');
    await expect(dialog.getByTestId('unlock-cancel-cap')).toContainText(
      'Bezahlt hast du 149,00 €. Zurück bekommst du 74,00 €: 75,00 € bleiben im Monatsdeckel (Dezember 2099), weil „Kinderfest“ ohne diese Veranstaltung mehr kosten würde.'
    );
  });
});
