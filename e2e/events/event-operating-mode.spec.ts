import type { Page } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';
import { EventsPage } from '../pages/events.page';

/**
 * Betriebsart je Veranstaltung: Auswahl beim Anlegen und Bearbeiten,
 * Vorgabe der Organisation, Sperre nach echten Bestellungen.
 *
 * Die Testorganisation hat kein Land (siehe fixtures/test.ts); die API ließe
 * dort keinen Wechsel zu. Deshalb sind die Antworten zur Betriebsart hier
 * nachgestellt — die Regeln selbst testet die API.
 */

const unique = (prefix: string) => `${prefix} ${Date.now()}`;
const OPTIONS = ['orders_only', 'cashless', 'full'].map((mode) => ({ mode, available: true, unavailableReason: null }));
const EVENT_MODE = /\/api\/organizations\/[0-9a-f-]{36}\/events\/[0-9a-f-]{36}\/operating-mode$/;

function modeState(operatingMode: string, lockedReason: string | null = null) {
  return {
    country: 'DE',
    operatingMode,
    operatingModeSince: null,
    tseActive: false,
    cashAllowed: false,
    cashWithoutTseByOperator: false,
    tokensAllowed: false,
    pricesVisible: operatingMode !== 'orders_only',
    organizationOperatingMode: 'full',
    options: OPTIONS,
    lockedReason,
    history: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        createdAt: '2026-12-21T10:00:00.000Z',
        eventId: '00000000-0000-4000-8000-000000000002',
        eventName: 'Fest',
        fromMode: 'full',
        toMode: 'cashless',
        changedByName: 'Admin User',
      },
    ],
  };
}

/** Nachgestellter Stand der Betriebsart; liefert die geschickten Wechsel. */
async function mockMode(page: Page, initial: string, lockedReason: string | null = null) {
  let mode = initial;
  const sent: unknown[] = [];
  await page.route(EVENT_MODE, async (route) => {
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fallback();
    if (method === 'PATCH') {
      const body = route.request().postDataJSON() as { operatingMode: string };
      sent.push(body);
      mode = body.operatingMode;
    }
    const origin = await page.evaluate(() => window.location.origin);
    await route.fulfill({
      json: { data: modeState(mode, lockedReason) },
      headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
    });
  });
  return sent;
}

test.describe('Operating mode per event', () => {
  test('the create dialog starts with the default and sends another choice', async ({ adminPage }) => {
    const events = new EventsPage(adminPage);
    await events.goto();
    await events.createButton.click();
    const modal = events.modal;
    const field = modal.getByTestId('event-mode');

    await expect(field.getByRole('radio', { name: /^Alle Funktionen/ })).toBeChecked();
    await expect(field.getByTestId('event-mode-hint')).toContainText('Vorgabe deiner Organisation');
    await field.getByRole('radio', { name: /^Nur Bons/ }).check();

    // Ohne Land lehnte die API die Wahl ab — hier zählt, was die Oberfläche schickt.
    let sent: Record<string, unknown> = {};
    await adminPage.route(/\/api\/organizations\/[0-9a-f-]{36}\/events$/, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent = route.request().postDataJSON() as Record<string, unknown>;
      const { operatingMode: _mode, ...rest } = sent;
      await route.fulfill({ response: await route.fetch({ postData: rest }) });
    });
    await modal.getByRole('textbox', { name: 'Name' }).fill(unique('Nur Bons'));
    await modal.getByLabel('Startdatum').fill('2027-03-01');
    await modal.getByRole('button', { name: 'Erstellen' }).click();
    await expect(modal).toHaveCount(0);
    expect(sent.operatingMode).toBe('orders_only');
  });

  test('editing shows the event mode, its history and saves a change', async ({ adminPage }) => {
    // Organisation in Deutschland ohne TSE vortäuschen.
    await adminPage.route(/\/api\/auth\/me$/, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const json = (await response.json()) as {
        data?: { user?: { userOrganizations?: Array<{ organization?: Record<string, unknown> }> } };
      };
      for (const { organization } of json.data?.user?.userOrganizations ?? []) {
        if (organization) Object.assign(organization, { country: 'DE', tseActive: false, cashAllowed: false });
      }
      await route.fulfill({ response, json });
    });
    const events = new EventsPage(adminPage);
    await events.goto();
    const name = unique('Betriebsart');
    await events.createEvent({ name, startDate: '2027-03-01' });
    await expect(events.row(name).getByTestId('event-operating-mode').first()).toHaveText('Alle Funktionen');

    const sent = await mockMode(adminPage, 'cashless');
    await events.rowAction(name, 'Bearbeiten');
    const field = events.modal.getByTestId('event-mode');
    await expect(field.getByRole('radio', { name: /^Bargeldlos/ })).toBeChecked();
    await expect(field.getByTestId('event-mode-cash-blocked')).toHaveCount(0);
    await field.getByText('Verlauf').click();
    await expect(field.getByTestId('event-mode-history')).toContainText('Alle Funktionen → Bargeldlos');

    // Deutschland ohne TSE: Bargeld bleibt gesperrt, der Dialog sagt es.
    await field.getByRole('radio', { name: /^Alle Funktionen/ }).check();
    await expect(field.getByTestId('event-mode-cash-blocked')).toContainText('Bargeld bleibt in Deutschland gesperrt');

    await field.getByRole('radio', { name: /^Nur Bons/ }).check();
    await events.modal.getByRole('button', { name: 'Speichern' }).click();
    await expect(events.modal).toHaveCount(0);
    expect(sent).toEqual([{ operatingMode: 'orders_only' }]);
  });

  test('with real orders the mode is fixed and nothing is sent', async ({ adminPage }) => {
    const events = new EventsPage(adminPage);
    await events.goto();
    const name = unique('Gesperrt');
    await events.createEvent({ name, startDate: '2027-03-01' });

    const sent = await mockMode(adminPage, 'cashless', 'real_orders');
    await events.rowAction(name, 'Bearbeiten');
    const field = events.modal.getByTestId('event-mode');
    await expect(field.getByTestId('event-mode-hint')).toContainText('schon echte Bestellungen');
    await expect(field.getByRole('radio', { name: /^Nur Bons/ })).toBeDisabled();
    await events.modal.getByRole('button', { name: 'Speichern' }).click();
    await expect(events.modal).toHaveCount(0);
    expect(sent).toEqual([]);
  });

  test('the organization setting is the default for new events', async ({ adminPage }) => {
    await adminPage.goto('/settings?tab=org-mode');
    const section = adminPage.getByTestId('operating-mode-section');
    await expect(section).toContainText('Betriebsart für neue Veranstaltungen');
    await expect(section.getByTestId('operating-mode-default-note')).toContainText('bleiben bestehende Veranstaltungen, wie sie sind');
  });
});
