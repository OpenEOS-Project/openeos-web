import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';
import { EventsPage } from '../pages/events.page';

/**
 * Kauf mit Cloud-TSE: Angaben für die Mitteilung ans Finanzamt
 * (§ 146a Abs. 4 AO, Entscheidung 2026-11-30) — Steuernummer mit
 * Bundesland, W-IdNr., Festort und Auftrag zur Übermittlung.
 *
 * Die E2E-Suite läuft gegen eine eigenständige Installation ohne
 * Abrechnung. Wie in event-unlock-cancel.spec.ts werden der gehostete
 * Betrieb, der Abrechnungsstand und das Speichern der Pflichtangaben
 * vorgetäuscht; geprüft wird der Dialog und was er an die API schickt.
 */

const unique = (prefix: string) => `${prefix} ${Date.now()}`;

const MANDATE_TEXT =
  'OpenEOS übermittelt die Mitteilung über elektronische Aufzeichnungssysteme (§ 146a Abs. 4 AO) in unserem Auftrag an das Finanzamt. Die Verantwortung für die Angaben bleibt beim Verein.';

function masterData(overrides: Record<string, unknown> = {}) {
  return {
    values: {
      legalName: 'Musikverein Harmonie e.V.',
      street: 'Hauptstr. 1',
      zip: '12345',
      city: 'Musterstadt',
      taxNumber: '12/345/67890',
      taxState: '',
      taxNumberElster: null,
      vatId: 'DE123456789',
      wIdNr: '',
    },
    missing: [],
    missingWithTse: ['taxState', 'transmissionMandate'],
    country: 'DE',
    mandate: { status: 'none', version: '2026-11-30', text: MANDATE_TEXT },
    ...overrides,
  };
}

function billingBody(overrides: Record<string, unknown> = {}) {
  return {
    tse: { offer: 'included', surcharge: 0, missing: [], included: null, surchargeCharged: null },
    masterData: masterData(),
    venue: null,
    pricePerDay: 25,
    days: 1,
    price: 25,
    discountPercent: 0,
    discountReason: null,
    finalPrice: 25,
    onlinePaymentAvailable: true,
    eventOver: false,
    billingMode: 'prepaid',
    billingStatus: 'none',
    organizationName: 'E2E Verein',
    billingEmail: 'kasse@example.org',
    billingAddress: {
      name: 'Musikverein Harmonie e.V.',
      street: 'Hauptstr. 1',
      zip: '12345',
      city: 'Musterstadt',
    },
    paidAt: null,
    priceCharged: null,
    cancellation: {
      allowed: false,
      deadline: null,
      timezone: 'Europe/Berlin',
      blockedReason: 'not_paid',
    },
    lastCancellation: null,
    ...overrides,
  };
}

/** Tut so, als liefe die Installation gehostet mit Abrechnung (und in DE). */
async function pretendHosted(page: Page) {
  await page.route(/\/setup\/status$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data = {
      ...json.data,
      deployment: { mode: 'saas', billingEnabled: true, multiTenant: true },
    };
    await route.fulfill({ response, json });
  });
}

async function openCheckout(page: Page, eventName: string) {
  const eventsPage = new EventsPage(page);
  await eventsPage.goto();
  await eventsPage.createEvent({ name: eventName, startDate: '2027-02-13' });
  await pretendHosted(page);
  await page.route(/\/events\/[^/]+\/billing$/, (route) =>
    route.fulfill({ json: { data: billingBody() } })
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Veranstaltungen', level: 1 })).toBeVisible();
  await eventsPage.rowAction(eventName, 'Aktivieren');
  const dialog = page.locator('.modal__panel');
  await expect(dialog.getByTestId('checkout-master-data-notice')).toBeVisible();
  return dialog;
}

test.describe('Purchase with Cloud-TSE: tax office notification data', () => {
  test('asks for Bundesland, venue and mandate and sends them with the master data', async ({
    adminPage,
  }) => {
    const dialog = await openCheckout(adminPage, unique('Fasching'));
    await expect(dialog.getByTestId('checkout-master-data-notice')).toContainText(
      'Bundesland der Steuernummer'
    );
    await expect(dialog.getByTestId('checkout-master-data-notice')).toContainText(
      'Auftrag zur Übermittlung'
    );

    let body: Record<string, unknown> | null = null;
    await adminPage.route(/\/organizations\/[^/]+\/purchase-master-data$/, async (route) => {
      body = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        json: {
          data: masterData({
            values: { ...masterData().values, taxState: 'BW', taxNumberElster: '2812034567890' },
            missingWithTse: [],
            mandate: { status: 'granted', version: '2026-11-30', text: MANDATE_TEXT },
          }),
        },
      });
    });

    await dialog.getByRole('button', { name: 'Weiter' }).click();
    const form = dialog.getByTestId('purchase-master-data');
    await expect(form.getByTestId('purchase-md-mandate')).toContainText(MANDATE_TEXT);

    // Ohne Bundesland und Auftrag geht es nicht weiter.
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect(form.getByText('Bitte wähle das Bundesland deines Finanzamts.')).toBeVisible();
    await expect(form.getByText('Bitte bestätige den Auftrag zur Übermittlung.')).toBeVisible();
    expect(body).toBeNull();

    // Falsches Land: die Nummer passt nicht.
    await form.getByTestId('purchase-md-taxState').selectOption('BY');
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect(
      form.getByText('Die Steuernummer passt nicht zu diesem Bundesland – bitte prüf beides.')
    ).toBeVisible();

    await form.getByTestId('purchase-md-taxState').selectOption('BW');
    await expect(form.getByTestId('purchase-md-elster')).toContainText('2812034567890');
    await form.getByTestId('purchase-md-wIdNr').fill('de123456789-00001');
    await form.getByTestId('purchase-md-venue-elsewhere').check();
    await form.getByTestId('purchase-md-venue-name').fill('Festplatz am See');
    await form.getByTestId('purchase-md-venue-street').fill('Seeweg 3');
    await form.getByTestId('purchase-md-venue-zip').fill('12345');
    await form.getByTestId('purchase-md-venue-city').fill('Musterstadt');
    await form.getByTestId('purchase-md-mandate-checkbox').check();
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();

    await expect(dialog.getByTestId('checkout-venue')).toContainText(
      'Festplatz am See, Seeweg 3, 12345 Musterstadt'
    );
    expect(body).toMatchObject({
      taxNumber: '12/345/67890',
      taxState: 'BW',
      wIdNr: 'DE123456789-00001',
      venue: { name: 'Festplatz am See', street: 'Seeweg 3', zip: '12345', city: 'Musterstadt' },
      transmissionMandate: true,
      transmissionMandateVersion: '2026-11-30',
    });
    expect(typeof (body as unknown as { eventId: unknown }).eventId).toBe('string');
  });

  test('13-digit ELSTER number: the Bundesland follows from the number; USt-IdNr. alone is not enough', async ({
    adminPage,
  }) => {
    const dialog = await openCheckout(adminPage, unique('Seefest'));
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    const form = dialog.getByTestId('purchase-master-data');

    await form.getByTestId('purchase-md-taxNumber').fill('');
    await form.getByTestId('purchase-md-mandate-checkbox').check();
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect(form.getByText('Bitte gib die Steuernummer deines Vereins an.')).toBeVisible();

    await form.getByTestId('purchase-md-taxNumber').fill('9181081508155');
    await expect(form.getByTestId('purchase-md-taxState')).toHaveCount(0);
    await expect(form.getByTestId('purchase-md-elster')).toHaveText(
      'Bayern · 13-stellig für ELSTER: 9181081508155'
    );
  });

  test('without automatic Kassenmeldung: no mandate, notify yourself in Mein ELSTER', async ({
    adminPage,
  }) => {
    const eventName = unique('Selbst');
    const eventsPage = new EventsPage(adminPage);
    await eventsPage.goto();
    await eventsPage.createEvent({ name: eventName, startDate: '2027-02-13' });
    await pretendHosted(adminPage);
    await adminPage.route(/\/events\/[^/]+\/billing$/, (route) =>
      route.fulfill({
        json: {
          data: billingBody({
            masterData: masterData({
              missingWithTse: ['taxState'],
              kassenmeldung: { automatic: false },
            }),
          }),
        },
      })
    );
    let body: Record<string, unknown> | null = null;
    await adminPage.route(/\/organizations\/[^/]+\/purchase-master-data$/, async (route) => {
      body = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        json: {
          data: masterData({
            values: { ...masterData().values, taxState: 'BW', taxNumberElster: '2812034567890' },
            missingWithTse: [],
            kassenmeldung: { automatic: false },
          }),
        },
      });
    });
    await adminPage.reload();
    await eventsPage.rowAction(eventName, 'Aktivieren');
    const dialog = adminPage.locator('.modal__panel');
    const notice = dialog.getByTestId('checkout-master-data-notice');
    await expect(notice).toContainText('Bundesland der Steuernummer');
    await expect(notice).not.toContainText('Auftrag zur Übermittlung');
    await expect(notice).not.toContainText('OpenEOS');

    await dialog.getByRole('button', { name: 'Weiter' }).click();
    const form = dialog.getByTestId('purchase-master-data');
    await expect(form.getByTestId('purchase-md-self-notification')).toContainText(
      'Die Mitteilung ans Finanzamt machst du selbst in Mein ELSTER.'
    );
    await expect(
      form.getByRole('link', { name: 'Rechtliches → Angaben für die Finanzamt-Meldung' })
    ).toHaveAttribute('href', /\/legal\/elster$/);
    await expect(form.getByTestId('purchase-md-mandate')).toHaveCount(0);
    await expect(form).not.toContainText('OpenEOS übermittelt');

    // Bundesland bleibt Pflicht, der Auftrag nicht.
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect(form.getByText('Bitte wähle das Bundesland deines Finanzamts.')).toBeVisible();
    await expect(form.getByText('Bitte bestätige den Auftrag zur Übermittlung.')).toHaveCount(0);
    await form.getByTestId('purchase-md-taxState').selectOption('BW');
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect.poll(() => body).not.toBeNull();
    expect(body).toMatchObject({ taxNumber: '12/345/67890', taxState: 'BW' });
    expect(body).not.toHaveProperty('transmissionMandate');
  });

  test('revoked mandate: the purchase asks for it again', async ({ adminPage }) => {
    const eventName = unique('Widerruf');
    const eventsPage = new EventsPage(adminPage);
    await eventsPage.goto();
    await eventsPage.createEvent({ name: eventName, startDate: '2027-02-13' });
    await pretendHosted(adminPage);
    await adminPage.route(/\/events\/[^/]+\/billing$/, (route) =>
      route.fulfill({
        json: {
          data: billingBody({
            masterData: masterData({
              missingWithTse: ['taxState', 'transmissionMandate'],
              mandate: { status: 'revoked', version: '2026-11-30', text: MANDATE_TEXT },
            }),
          }),
        },
      })
    );
    await adminPage.reload();
    await eventsPage.rowAction(eventName, 'Aktivieren');
    const dialog = adminPage.locator('.modal__panel');
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    const form = dialog.getByTestId('purchase-master-data');
    await expect(form.getByTestId('purchase-md-mandate-revoked')).toContainText(
      'Für einen Kauf mit Cloud-TSE brauchen wir ihn wieder'
    );
    await expect(form.getByTestId('purchase-md-mandate-checkbox')).toBeVisible();
    await dialog.getByRole('button', { name: 'Speichern und weiter' }).click();
    await expect(form.getByText('Bitte bestätige den Auftrag zur Übermittlung.')).toBeVisible();
  });
});
