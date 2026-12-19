import type { Page, Route } from '@playwright/test';

import { expect, loginAs, test } from '../fixtures/auth.fixture';
import { TEST_ADMIN, TEST_USER } from '../fixtures/test-data';

/**
 * Organisation ohne Land (aus der Zeit vor der Länderpflicht, früher meist
 * „Alle Funktionen (Bestand)“): Admins legen das Land beim Anmelden einmal
 * fest — ein Dialog, der sich nicht wegklicken lässt (nur Abmelden).
 * Andere Mitglieder sehen nichts. Land und Antwort werden vorgetäuscht;
 * die Regel selbst testet die API.
 */

type OrgPatch = Record<string, unknown>;

const ORG_DETAIL = /\/organizations\/[0-9a-f-]{36}$/;
const ORG_COUNTRY = /\/organizations\/[0-9a-f-]{36}\/country$/;

async function patchJson(
  route: Route,
  patch: (data: Record<string, unknown>) => Record<string, unknown>
) {
  if (route.request().method() === 'OPTIONS') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = patch(json.data ?? {});
  await route.fulfill({ response, json });
}

/** Organisation ohne Land, bis `PATCH …/country` ein Land setzt. */
async function withoutCountry(page: Page) {
  const state: { country: string | null; patched: string[] } = { country: null, patched: [] };
  const org = (): OrgPatch => ({ country: state.country });
  const patchUser = (data: Record<string, unknown>) => {
    const user = data.user as { userOrganizations?: { organization?: OrgPatch }[] } | undefined;
    for (const membership of user?.userOrganizations ?? []) {
      if (membership.organization) Object.assign(membership.organization, org());
    }
    return data;
  };
  await page.route('**/api/auth/login', (route) => patchJson(route, patchUser));
  await page.route('**/api/auth/me', (route) => patchJson(route, patchUser));
  await page.route(ORG_DETAIL, (route) =>
    route.request().method() === 'GET'
      ? patchJson(route, (data) => ({ ...data, ...org() }))
      : route.fallback()
  );
  await page.route(ORG_COUNTRY, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const body = route.request().postDataJSON() as { country: string };
    state.patched.push(body.country);
    state.country = body.country;
    await route.fulfill({ json: { data: { country: body.country, operatingMode: 'full' } } });
  });
  return state;
}

test.describe('country required dialog', () => {
  test('admin: blocking dialog until the country is set, then gone', async ({ page }) => {
    const state = await withoutCountry(page);
    await loginAs(page, TEST_ADMIN);

    const dialog = page.getByTestId('country-required-dialog');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('dialog', { name: 'In welchem Land ist deine Organisation?' })
    ).toBeVisible();
    await expect(dialog).toContainText('nur mit Cloud-TSE');
    // Nicht wegklickbar: kein Schließen-Knopf, Escape und Klick daneben tun nichts.
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(dialog).toBeVisible();
    // Ein Ausweg bleibt: Abmelden.
    await expect(dialog.getByRole('button', { name: 'Abmelden' })).toBeVisible();

    const submit = dialog.getByTestId('country-required-submit');
    await expect(submit).toBeDisabled();
    await dialog.getByRole('combobox').selectOption('DE');
    await expect(submit).toHaveText('Deutschland festlegen');
    await submit.click();

    await expect(dialog).toHaveCount(0);
    expect(state.patched).toEqual(['DE']);
    await expect(page.getByText('Land festgelegt: Deutschland')).toBeVisible();
  });

  test('member: nothing blocks', async ({ page }) => {
    await withoutCountry(page);
    await loginAs(page, TEST_USER);
    await expect(page.getByTestId('country-required-dialog')).toHaveCount(0);
  });

  test('organization with a country: no dialog', async ({ adminPage }) => {
    await expect(adminPage.getByTestId('country-required-dialog')).toHaveCount(0);
  });
});
