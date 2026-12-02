import type { Page, Route } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';
import { EventsPage } from '../pages/events.page';

/**
 * Demo-Veranstaltung mit Beispieldaten — die Oberfläche.
 *
 * Die Antworten von `/demo-event` werden vorgetäuscht: die E2E-Suite läuft
 * gegen das API-Abbild von `dev`, und was die API beim Anlegen erzeugt,
 * prüfen deren eigene Tests (demo-event.db.spec.ts). Geprüft wird hier der
 * Weg durch die Oberfläche: anlegen, PINs sehen, Anleitung, Demo-Kennzeichen,
 * löschen.
 */

const DEMO_ID = '00000000-0000-4000-8000-00000000d3e0';

function demoEvent(organizationId: string) {
  const now = new Date();
  return {
    id: DEMO_ID,
    organizationId,
    name: 'Sommerfest Musterverein',
    description: 'Demo-Veranstaltung mit Beispieldaten zum Ausprobieren.',
    startDate: now.toISOString(),
    endDate: new Date(now.getTime() + 2 * 86_400_000).toISOString(),
    status: 'inactive',
    isDemo: true,
    billingStatus: 'none',
    phase: 'test',
    settings: { shop: { enabled: true } },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

async function mockDemoApi(page: Page) {
  let created: ReturnType<typeof demoEvent> | null = null;
  let deleted = false;

  await page.route(/\/organizations\/([^/]+)\/demo-event$/, async (route: Route) => {
    const organizationId = /organizations\/([^/]+)\/demo-event/.exec(route.request().url())![1];
    const method = route.request().method();
    if (method === 'GET') {
      return route.fulfill({ json: { data: created } });
    }
    if (method === 'POST') {
      created = demoEvent(organizationId);
      return route.fulfill({
        json: {
          data: {
            event: created,
            created: true,
            started: false,
            waiters: [
              { id: 'w1', name: 'Anna (Demo)', shortName: 'Anna', role: 'lead', pin: '4821' },
              { id: 'w2', name: 'Ben (Demo)', shortName: 'Ben', role: 'service', pin: '7395' },
            ],
            counts: { categories: 5, products: 17, tables: 10, orders: 30, shifts: 9 },
          },
        },
      });
    }
    if (method === 'DELETE') {
      created = null;
      deleted = true;
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fallback();
  });

  // Die Liste zeigt die (vorgetäuschte) Demo wie eine echte Veranstaltung.
  await page.route(/\/organizations\/[^/]+\/events(\?.*)?$/, async (route: Route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    if (created) json.data = [created, ...(json.data ?? [])];
    await route.fulfill({ response, json });
  });

  return { wasDeleted: () => deleted };
}

test.describe('Demo event', () => {
  test('creates a demo, shows the PINs and the guide, and deletes it again', async ({ adminPage }) => {
    const api = await mockDemoApi(adminPage);
    const eventsPage = new EventsPage(adminPage);
    await eventsPage.goto();

    const main = adminPage.getByRole('main');
    await main
      .getByRole('button', { name: /Demo-Veranstaltung anlegen|Mit Beispieldaten ausprobieren/ })
      .first()
      .click();

    const dialog = adminPage.getByRole('dialog', { name: 'Deine Demo ist bereit' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('demo-pin')).toHaveText(['4821', '7395']);
    // Lief gerade etwas anderes, bleibt die Demo pausiert — der Dialog sagt das.
    await expect(dialog).toContainText('pausiert');
    await dialog.getByRole('button', { name: 'Zur Anleitung' }).click();

    const guide = adminPage.getByRole('region', { name: /So probierst du es aus/ });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole('link', { name: 'Kasse öffnen' })).toHaveAttribute('href', /\/device\/pair\?type=pos/);
    await expect(guide).toContainText('4821');
    await expect(guide.getByRole('button', { name: 'Demo starten' })).toBeVisible();

    // Kennzeichen in der Liste, kein Aktivieren für die Demo.
    const row = eventsPage.row('Sommerfest Musterverein');
    await expect(row.getByText('Demo', { exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Aktivieren', exact: true })).toHaveCount(0);

    await guide.getByRole('button', { name: 'Demo löschen' }).click();
    const confirm = adminPage.getByRole('dialog', { name: 'Demo-Veranstaltung löschen?' });
    await confirm.getByRole('button', { name: 'Endgültig löschen' }).click();
    await expect(guide).toBeHidden();
    expect(api.wasDeleted()).toBe(true);
  });
});
