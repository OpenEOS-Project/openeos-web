import type { Page, Route } from '@playwright/test';

import { loginAs, test, expect } from '../fixtures/auth.fixture';
import { TEST_ADMIN } from '../fixtures/test-data';

/**
 * Eigene Installation und TSE-Hinweise (Entscheidung 2026-12-01):
 *
 * - Bestand in Deutschland: der Hinweis erscheint jetzt auch auf einer
 *   eigenen Installation (Dashboard und Betriebsart), mit eigenem Text ohne
 *   „Cloud-TSE unter Integrationen“.
 * - `ALLOW_CASH_WITHOUT_TSE`: der Betreiber gibt Bargeld ohne TSE frei →
 *   dauerhafte Warnung (§ 146a AO) für Admins.
 * - Neue Organisationen (DE, ohne TSE): Bargeld gesperrt, Hinweis ohne
 *   Cloud-TSE-Angebot.
 *
 * Die E2E-Suite läuft gegen eine eigene Installation; Land, Bestand und die
 * abgeleiteten Werte werden in den Antworten vorgetäuscht. Die Regel selbst
 * testet die API (operating-mode.util.spec.ts).
 */

type OrgPatch = Record<string, unknown>;

const ORG_DETAIL = /\/organizations\/[0-9a-f-]{36}$/;
const ORG_MODE = /\/organizations\/[0-9a-f-]{36}\/operating-mode$/;

const OPTIONS = [
  { mode: 'orders_only', available: true, unavailableReason: null },
  { mode: 'cashless', available: true, unavailableReason: null },
  { mode: 'full', available: true, unavailableReason: null },
];

const LEGACY_DE: OrgPatch = {
  country: 'DE',
  operatingMode: 'full',
  operatingModeLegacy: true,
  tseActive: false,
  cashAllowed: true,
  cashWithoutTseByOperator: false,
};

const OPERATOR_CASH_DE: OrgPatch = {
  country: 'DE',
  operatingMode: 'full',
  operatingModeLegacy: false,
  tseActive: false,
  cashAllowed: true,
  cashWithoutTseByOperator: true,
};

const NEW_DE: OrgPatch = {
  country: 'DE',
  operatingMode: 'full',
  operatingModeLegacy: false,
  tseActive: false,
  cashAllowed: false,
  cashWithoutTseByOperator: false,
};

async function patchJson(route: Route, patch: (data: Record<string, unknown>) => Record<string, unknown>) {
  if (route.request().method() === 'OPTIONS') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = patch(json.data ?? {});
  await route.fulfill({ response, json });
}

/** Organisation in Anmeldung, /auth/me, Detail und Betriebsart vortäuschen. */
async function pretend(page: Page, org: OrgPatch, deployment: OrgPatch = {}) {
  const patchUser = (data: Record<string, unknown>) => {
    const user = data.user as { userOrganizations?: { organization?: OrgPatch }[] } | undefined;
    for (const membership of user?.userOrganizations ?? []) {
      if (membership.organization) Object.assign(membership.organization, org);
    }
    return data;
  };
  await page.route('**/api/auth/login', (route) => patchJson(route, patchUser));
  await page.route('**/api/auth/me', (route) => patchJson(route, patchUser));
  await page.route(/\/setup\/status$/, (route) =>
    patchJson(route, (data) => ({
      ...data,
      deployment: { ...(data.deployment as OrgPatch), mode: 'selfhosted', ...deployment },
    })),
  );
  await page.route(ORG_DETAIL, (route) =>
    route.request().method() === 'GET' ? patchJson(route, (data) => ({ ...data, ...org })) : route.fallback(),
  );
  await page.route(ORG_MODE, (route) =>
    route.request().method() === 'GET'
      ? patchJson(route, (data) => ({ ...data, ...org, options: OPTIONS, tseSetup: null }))
      : route.fallback(),
  );
}

test.describe('self-hosted TSE notices', () => {
  test('legacy in Germany: notice on dashboard and settings, without the cloud TSE upsell', async ({ page }) => {
    await pretend(page, LEGACY_DE);
    await loginAs(page, TEST_ADMIN);

    const dashboardNotice = page.getByTestId('legacy-notice-de');
    await expect(dashboardNotice).toBeVisible();
    await expect(dashboardNotice).toContainText('nur im gehosteten Angebot');
    await expect(dashboardNotice).toContainText('ALLOW_CASH_WITHOUT_TSE');
    await expect(dashboardNotice).not.toContainText('Cloud-TSE unter Integrationen');
    await expect(dashboardNotice.getByRole('link', { name: 'Mehr dazu in der Doku' })).toHaveAttribute(
      'href',
      /selbst-betreiben\/gehostet-oder-selbst#bargeld-und-tse$/,
    );
    await expect(page.getByTestId('cash-without-tse-notice')).toHaveCount(0);

    await page.goto('/settings?tab=org-mode');
    const section = page.getByTestId('operating-mode-section');
    await expect(section.getByTestId('legacy-notice-de')).toContainText('nur im gehosteten Angebot');
    await expect(section.getByTestId('country-notice-de')).toContainText('richtet der Betreiber eine TSE selbst ein');
    await expect(section.getByTestId('country-notice-de')).not.toContainText('Herstellerbescheinigung');
  });

  test('ALLOW_CASH_WITHOUT_TSE: persistent warning on dashboard and in the operating mode', async ({ page }) => {
    await pretend(page, OPERATOR_CASH_DE, { allowCashWithoutTse: true });
    await loginAs(page, TEST_ADMIN);

    const notice = page.getByTestId('cash-without-tse-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Bargeld ohne TSE – vom Betreiber freigegeben');
    await expect(notice).toContainText('§ 146a AO');
    await expect(notice).toContainText('Das ist keine Steuerberatung.');
    // Nicht wegklickbar.
    await expect(notice.getByRole('button')).toHaveCount(0);
    await expect(page.getByTestId('legacy-notice-de')).toHaveCount(0);

    await page.goto('/settings?tab=org-mode');
    const section = page.getByTestId('operating-mode-section');
    await expect(section.getByTestId('cash-without-tse-notice')).toBeVisible();
    await expect(section.getByText('Bargeld nur mit TSE')).toHaveCount(0);
  });

  test('new organization in Germany without TSE: cash blocked, hint without cloud TSE upsell', async ({ page }) => {
    await pretend(page, NEW_DE);
    await loginAs(page, TEST_ADMIN);

    await expect(page.getByTestId('legacy-notice-de')).toHaveCount(0);
    await expect(page.getByTestId('cash-without-tse-notice')).toHaveCount(0);

    await page.goto('/settings?tab=org-mode');
    const section = page.getByTestId('operating-mode-section');
    await expect(section.getByText('Bargeld nur mit TSE')).toBeVisible();
    await expect(section.getByText('Bargeld kommt mit der Cloud-TSE')).toHaveCount(0);
    await expect(section.getByTestId('operating-mode-option-full')).toContainText(
      'auf einer eigenen Installation richtet sie der Betreiber ein',
    );
  });
});
