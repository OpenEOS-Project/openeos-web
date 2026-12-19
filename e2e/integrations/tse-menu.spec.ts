import type { Page, Route } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';
import { DashboardPage } from '../pages/dashboard.page';

/**
 * Cloud-TSE mit eigenem Eintrag in der Seitenleiste (/tse) statt im
 * Integrationskatalog.
 *
 * Sichtbar für Admins von Organisationen in Deutschland in „Alle
 * Funktionen“ (auch Bestand), gehostet — eigenständig nur mit angebundener
 * TSE — und überall, wo es schon eine TSE gab (Exporte). Die E2E-Suite
 * läuft gegen eine eigene Installation; Betrieb, Land, Betriebsart und
 * TSE-Stand werden deshalb in den Antworten vorgetäuscht (Anmeldung über
 * /auth/me, Organisation, GET …/tse). Die Regel selbst testen die
 * Unit-Tests (isTseMenuVisible).
 */

const AUTH_ME = /\/auth\/me$/;
const ORG_DETAIL = /\/organizations\/[0-9a-f-]{36}$/;
const ORG_TSE = /\/organizations\/[0-9a-f-]{36}\/tse$/;

type OrgPatch = {
  country: string;
  operatingMode: 'orders_only' | 'cashless' | 'full';
  operatingModeLegacy?: boolean;
  tseState?: 'deactivated' | null;
};

async function patchJson(route: Route, patch: (data: Record<string, unknown>) => Record<string, unknown>) {
  if (route.request().method() !== 'GET') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = patch(json.data ?? {});
  await route.fulfill({ response, json });
}

function organizationFields(org: OrgPatch, hosted: boolean) {
  return {
    country: org.country,
    operatingMode: org.operatingMode,
    operatingModeLegacy: org.operatingModeLegacy ?? false,
    tseActive: false,
    cashAllowed: false,
    tse: {
      available: false,
      availability: hosted ? 'coming_soon' : 'not_configured',
      integrationEnabled: false,
      active: false,
      state: org.tseState ?? null,
      serialNumber: org.tseState ? 'a1b2c3d4e5f6a7b8c9d0' : null,
      clientId: null,
    },
  };
}

async function pretend(page: Page, org: OrgPatch, { hosted }: { hosted: boolean }) {
  if (hosted) {
    await page.route(/\/setup\/status$/, (route) =>
      patchJson(route, (data) => ({
        ...data,
        deployment: { mode: 'saas', billingEnabled: true, multiTenant: true },
      })),
    );
  }
  const fields = organizationFields(org, hosted);
  // Die Seitenleiste liest die Organisation aus der Anmeldung (/auth/me).
  // Der Admin der Suite ist zugleich Administrator der Installation —
  // gehostet bekäme er die Betreibernavigation; hier zählt die der
  // Organisation, deshalb ohne Super-Admin.
  await page.route(AUTH_ME, (route) =>
    patchJson(route, (data) => {
      const user = (data.user ?? {}) as { userOrganizations?: Array<{ organization?: Record<string, unknown> }> };
      return {
        ...data,
        user: {
          ...user,
          isSuperAdmin: false,
          userOrganizations: (user.userOrganizations ?? []).map((membership) => ({
            ...membership,
            organization: { ...(membership.organization ?? {}), ...fields },
          })),
        },
      };
    }),
  );
  await page.route(ORG_DETAIL, (route) => patchJson(route, (data) => ({ ...data, ...fields })));
  await page.route(ORG_TSE, (route) =>
    patchJson(route, (data) => ({
      ...data,
      available: false,
      availability: hosted ? 'coming_soon' : 'not_configured',
      integrationEnabled: false,
      country: org.country,
      eligibility: { ok: false, reason: 'TSE_NOT_AVAILABLE', availableFrom: null, event: null },
      unit: null,
      history: [],
    })),
  );
}

function pathOf(page: Page): string {
  return new URL(page.url()).pathname;
}

test.describe('Cloud-TSE menu item', () => {
  test('hosted, Germany, „Alle Funktionen“: own entry next to „Rechtliches“, not in the catalog, old URL redirects', async ({
    adminPage,
  }) => {
    await pretend(adminPage, { country: 'DE', operatingMode: 'full' }, { hosted: true });
    const dashboard = new DashboardPage(adminPage);

    await adminPage.goto('/integrations');
    await expect(adminPage.getByRole('heading', { name: 'Integrationen', level: 1 })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /^SumUp/ })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /^Cloud-TSE/ })).toHaveCount(0);

    const link = dashboard.navLink('Cloud-TSE');
    await expect(link).toBeVisible();
    // Gleich nach „Rechtliches“, in derselben Gruppe.
    const labels = (await dashboard.navigation.getByRole('link').allInnerTexts()).map((text) => text.trim());
    expect(labels.indexOf('Cloud-TSE')).toBe(labels.indexOf('Rechtliches') + 1);

    await link.click();
    await expect.poll(() => pathOf(adminPage)).toBe('/tse');
    await expect(adminPage.getByRole('heading', { name: 'Cloud-TSE', level: 1 })).toBeVisible();
    await expect(adminPage.getByTestId('tse-integration')).toHaveAttribute('data-step', 'coming_soon');
    // Kein Schalter mehr: die TSE kommt mit dem Kauf einer Veranstaltung.
    await expect(adminPage.getByRole('button', { name: 'Aktivieren', exact: true })).toHaveCount(0);
    await expect(adminPage.getByRole('button', { name: 'Deaktivieren', exact: true })).toHaveCount(0);

    // Alte Adresse (Mails, Lesezeichen) führt auf die neue Seite.
    await adminPage.goto('/integrations/tse');
    await expect.poll(() => pathOf(adminPage)).toBe('/tse');
    await expect(adminPage.getByTestId('tse-integration')).toBeVisible();
    await adminPage.goto('/en/integrations/tse');
    await expect.poll(() => pathOf(adminPage)).toBe('/en/tse');
    await expect(adminPage.getByRole('heading', { name: 'Cloud TSE', level: 1 })).toBeVisible();
  });

  test('legacy „Alle Funktionen (Bestand)“ in Germany also gets the entry', async ({ adminPage }) => {
    await pretend(adminPage, { country: 'DE', operatingMode: 'full', operatingModeLegacy: true }, { hosted: true });
    await adminPage.goto('/dashboard');
    await expect(new DashboardPage(adminPage).navLink('Cloud-TSE')).toBeVisible();
  });

  for (const [title, org] of [
    ['„Nur Bons“', { country: 'DE', operatingMode: 'orders_only' }],
    ['„Bargeldlos“', { country: 'DE', operatingMode: 'cashless' }],
    ['outside Germany', { country: 'AT', operatingMode: 'full' }],
  ] as const) {
    test(`hidden for ${title}; the page sends you to the dashboard`, async ({ adminPage }) => {
      await pretend(adminPage, org, { hosted: true });
      await adminPage.goto('/dashboard');
      const dashboard = new DashboardPage(adminPage);
      await expect(dashboard.navLink('Rechtliches')).toBeVisible();
      await expect(dashboard.navLink('Cloud-TSE')).toHaveCount(0);

      await adminPage.goto('/tse');
      await expect.poll(() => pathOf(adminPage)).toBe('/dashboard');
    });
  }

  test('stays reachable after a TSE existed (exports), even without „Alle Funktionen“', async ({ adminPage }) => {
    await pretend(adminPage, { country: 'DE', operatingMode: 'cashless', tseState: 'deactivated' }, { hosted: true });
    await adminPage.goto('/dashboard');
    await expect(new DashboardPage(adminPage).navLink('Cloud-TSE')).toBeVisible();
  });

  test('self-hosted without a TSE: no entry, the page sends you to the dashboard', async ({ adminPage }) => {
    await pretend(adminPage, { country: 'DE', operatingMode: 'full' }, { hosted: false });
    await adminPage.goto('/dashboard');
    const dashboard = new DashboardPage(adminPage);
    await expect(dashboard.navLink('Rechtliches')).toBeVisible();
    await expect(dashboard.navLink('Cloud-TSE')).toHaveCount(0);

    await adminPage.goto('/tse');
    await expect.poll(() => pathOf(adminPage)).toBe('/dashboard');
  });

  test('members never see it', async ({ memberPage }) => {
    await pretend(memberPage, { country: 'DE', operatingMode: 'full' }, { hosted: true });
    await memberPage.goto('/dashboard');
    await expect(new DashboardPage(memberPage).navLink('Cloud-TSE')).toHaveCount(0);

    await memberPage.goto('/tse');
    await expect.poll(() => pathOf(memberPage)).toBe('/dashboard');
  });
});
