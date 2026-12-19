import type { Page, Route } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';
import { todayKey } from '../fixtures/test-data';
import { EventsPage } from '../pages/events.page';

/**
 * Cloud-TSE „Bald verfügbar“: Die gehostete Installation läuft ohne
 * Swissbit-Vertrag (`TSE_PROVIDER=none`, `TSE_COMING_SOON=true`) und meldet
 * `availability: 'coming_soon'`. Eine eigene Installation ohne Provider
 * meldet `not_configured` und behält „Nicht verfügbar“.
 *
 * Die E2E-Suite läuft gegen eine eigene Installation; Betrieb, Land und
 * TSE-Stand werden deshalb in den Antworten vorgetäuscht. Geprüft wird die
 * Oberfläche — die Regel selbst testet die API (tse-availability.spec.ts).
 */

type Availability = 'coming_soon' | 'not_configured';

const AUTH_ME = /\/auth\/me$/;
const ORG_DETAIL = /\/organizations\/[0-9a-f-]{36}$/;
const ORG_TSE = /\/organizations\/[0-9a-f-]{36}\/tse$/;
const ORG_MODE = /\/organizations\/[0-9a-f-]{36}\/operating-mode$/;

async function patchJson(route: Route, patch: (data: Record<string, unknown>) => Record<string, unknown>) {
  if (route.request().method() !== 'GET') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = patch(json.data ?? {});
  await route.fulfill({ response, json });
}

function tseSummary(availability: Availability) {
  return {
    available: false,
    availability,
    integrationEnabled: false,
    active: false,
    state: null,
    serialNumber: null,
    clientId: null,
  };
}

type Mode = 'cashless' | 'full';

/**
 * Deutschland ohne TSE, standardmäßig „Bargeldlos“ — „Alle Funktionen“ ist
 * trotzdem wählbar (Bargeld erst mit TSE). Mit `mode: 'full'` gibt es den
 * Eintrag „Cloud-TSE“ in der Seitenleiste (die liest die Organisation aus
 * /auth/me).
 */
async function pretend(
  page: Page,
  availability: Availability,
  { hosted, mode = 'cashless' }: { hosted: boolean; mode?: Mode },
) {
  if (hosted) {
    await page.route(/\/setup\/status$/, (route) =>
      patchJson(route, (data) => ({
        ...data,
        deployment: { mode: 'saas', billingEnabled: true, multiTenant: true },
      })),
    );
  }
  const fields = {
    country: 'DE',
    operatingMode: mode,
    operatingModeLegacy: false,
    tseActive: false,
    cashAllowed: false,
    tse: tseSummary(availability),
  };
  await page.route(AUTH_ME, (route) =>
    patchJson(route, (data) => {
      const user = (data.user ?? {}) as { userOrganizations?: Array<{ organization?: Record<string, unknown> }> };
      return {
        ...data,
        user: {
          ...user,
          userOrganizations: (user.userOrganizations ?? []).map((membership) => ({
            ...membership,
            organization: { ...(membership.organization ?? {}), ...fields },
          })),
        },
      };
    }),
  );
  await page.route(ORG_DETAIL, (route) => patchJson(route, (data) => ({ ...data, ...fields })));
  await page.route(ORG_MODE, (route) =>
    patchJson(route, (data) => ({
      ...data,
      country: 'DE',
      operatingMode: mode,
      operatingModeLegacy: false,
      tseActive: false,
      cashAllowed: false,
      options: [
        { mode: 'orders_only', available: true, unavailableReason: null },
        { mode: 'cashless', available: true, unavailableReason: null },
        { mode: 'full', available: true, unavailableReason: null },
      ],
      tseSetup: null,
    })),
  );
  await page.route(ORG_TSE, (route) =>
    patchJson(route, (data) => ({
      ...data,
      available: false,
      availability,
      integrationEnabled: false,
      country: 'DE',
      eligibility: { ok: false, reason: 'TSE_NOT_AVAILABLE', availableFrom: null, event: null },
      unit: null,
    })),
  );
}

const SOON_TEXT =
  'Die Cloud-TSE für Barzahlungen in Deutschland kommt in Kürze. Bis dahin kassierst du in „Alle Funktionen“ mit Karte und online.';

test.describe('Cloud-TSE coming soon', () => {
  test('hosted without provider: the Cloud-TSE page says „Bald verfügbar“', async ({ adminPage }) => {
    await pretend(adminPage, 'coming_soon', { hosted: true, mode: 'full' });

    // Nicht mehr im Katalog, sondern mit eigenem Eintrag in der Seitenleiste.
    await adminPage.goto('/integrations');
    await expect(adminPage.getByRole('button', { name: /^Cloud-TSE/ })).toHaveCount(0);

    await adminPage.goto('/tse');
    const page = adminPage.getByTestId('tse-integration');
    await expect(page).toHaveAttribute('data-step', 'coming_soon');
    await expect(page.getByText('Bald verfügbar', { exact: true }).first()).toBeVisible();
    await expect(adminPage.getByTestId('tse-hint')).toContainText(SOON_TEXT);
    await expect(page.getByText('Auf diesem Server nicht eingerichtet')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Jetzt einrichten' })).toHaveCount(0);
  });

  test('hosted without provider: operating modes say „Bald verfügbar“', async ({ adminPage }) => {
    await pretend(adminPage, 'coming_soon', { hosted: true });

    await adminPage.goto('/settings?tab=org-mode');
    const full = adminPage.getByTestId('operating-mode-option-full');
    // Wählbar ohne TSE: kein „Bald verfügbar“-Sperrvermerk, Bargeld kommt mit der Cloud-TSE.
    await expect(full).toContainText('Verfügbar');
    await expect(full).toContainText('In Deutschland kommt Bargeld mit der Cloud-TSE.');
    await expect(full.getByRole('radio')).toBeEnabled();
    await expect(full.getByTestId('operating-mode-tse')).toContainText('Cloud-TSE bald verfügbar');
    await expect(adminPage.getByTestId('country-notice-de')).toContainText('die kommt in Kürze');
  });

  test('checkout: no Cloud-TSE question, only the „Bald verfügbar“ note', async ({ adminPage }) => {
    const events = new EventsPage(adminPage);
    await events.goto();
    const eventName = `TSE bald ${Date.now()}`;
    await events.createEvent({ name: eventName, startDate: todayKey() });

    await pretend(adminPage, 'coming_soon', { hosted: true });
    // Bestand in Deutschland: mit verfügbarer TSE käme hier die Frage.
    await adminPage.route(/\/events\/[^/]+\/billing$/, (route) =>
      route.fulfill({
        json: {
          data: {
            pricePerDay: 25,
            days: 1,
            price: 25,
            discountPercent: 0,
            discountReason: null,
            finalPrice: 25,
            onlinePaymentAvailable: true,
            billingMode: 'prepaid',
            billingStatus: 'none',
            organizationName: 'E2E Verein',
            billingEmail: 'kasse@example.org',
            billingAddress: { street: 'Hauptstr. 1', zip: '12345', city: 'Musterstadt' },
            paidAt: null,
            priceCharged: null,
            cancellation: { allowed: false, deadline: null, timezone: 'Europe/Berlin', blockedReason: 'not_paid' },
            lastCancellation: null,
            tse: { offer: null, surcharge: 0, missing: [], comingSoon: true, included: null, surchargeCharged: null },
          },
        },
      }),
    );
    await events.goto();
    // Symbolknopf in der Zeile bzw. ⋯-Menü (DataTable).
    await events.rowAction(eventName, 'Aktivieren');
    await expect(adminPage.getByRole('heading', { name: 'Veranstaltung aktivieren' })).toBeVisible();
    const note = adminPage.getByTestId('checkout-tse-coming-soon');
    await expect(note).toContainText('Bald verfügbar');
    await expect(note).toContainText('Die Cloud-TSE für Barzahlungen in Deutschland kommt in Kürze.');
    await expect(adminPage.getByTestId('checkout-tse')).toHaveCount(0);
    await expect(adminPage.getByTestId('checkout-tse-yes')).toHaveCount(0);
  });

  test('self-hosted without provider keeps „Nicht verfügbar“', async ({ adminPage }) => {
    await pretend(adminPage, 'not_configured', { hosted: false });

    // Weder Katalogkarte noch Eintrag in der Seitenleiste (siehe tse-menu.spec.ts).
    await adminPage.goto('/integrations');
    await expect(adminPage.getByRole('button', { name: /^Cloud-TSE/ })).toHaveCount(0);

    await adminPage.goto('/settings?tab=org-mode');
    const full = adminPage.getByTestId('operating-mode-option-full');
    await expect(full).toContainText('Verfügbar');
    await expect(full.getByRole('radio')).toBeEnabled();
    await expect(full).not.toContainText('Bald verfügbar');
    await expect(adminPage.getByTestId('country-notice-de')).not.toContainText('die kommt in Kürze');
  });
});
