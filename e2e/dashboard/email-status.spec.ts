import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';
import { fillUiCountry } from '../fixtures/test';
import { TEST_USER } from '../fixtures/test-data';
import { VIEWPORTS, expectNoHorizontalOverflow } from '../fixtures/responsive';

/*
 * Unbestätigte Adressen in den Super-Admin-Listen und der Hinweis nach einem
 * verworfenen Passwort. Beides gibt es nur im gehosteten Betrieb, die
 * Antworten der API sind deshalb vorgetäuscht.
 */

const UNCONFIRMED = 'Nicht bestätigt';

for (const viewport of VIEWPORTS) {
  test(`users: label and filter at ${viewport.width}x${viewport.height}`, async ({ adminPage: page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const asked: (string | null)[] = [];
    await page.route(/\/admin\/users(\?.*)?$/, async (route) => {
      const status = new URL(route.request().url()).searchParams.get('emailStatus');
      asked.push(status);
      const upstream = new URL(route.request().url());
      upstream.searchParams.delete('emailStatus');
      const response = await route.fetch({ url: upstream.toString() });
      const json = await response.json();
      const open = {
        ...json.data[0],
        id: '00000000-0000-4000-8000-000000000001',
        email: 'offen@example.com',
        firstName: 'Olga',
        lastName: 'Offen',
        isSuperAdmin: false,
        emailVerifiedAt: null,
        lastLoginAt: null,
      };
      json.data = status === 'unconfirmed' ? [open] : [...json.data, open];
      await route.fulfill({ response, json });
    });
    await page.goto('/users');

    const open = page.getByRole('row').filter({ hasText: 'offen@example.com' });
    await expect(open.getByTestId('email-unconfirmed').filter({ visible: true })).toHaveText('E-Mail nicht bestätigt');
    const own = page.getByRole('row').filter({ hasText: TEST_USER.email });
    await expect(own.getByTestId('email-unconfirmed')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    await page.getByText(UNCONFIRMED, { exact: true }).click();
    await expect(own).toHaveCount(0);
    await expect(open).toBeVisible();
    expect(asked).toContain('unconfirmed');
  });
}

async function mockPasswordHint(page: Page) {
  const state = { hint: true };
  await page.route(/\/auth\/me$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.user = { ...json.data.user, hasPassword: false, passwordHint: state.hint };
    fillUiCountry(json.data);
    await route.fulfill({ response, json });
  });
  await page.route('**/auth/password-hint/dismiss', (route) => {
    state.hint = false;
    return route.fulfill({ status: 200, json: { data: {} } });
  });
}

test('password hint: leads to the settings and can be dismissed', async ({ adminPage: page }) => {
  await mockPasswordHint(page);
  await page.goto('/dashboard');
  const hint = page.getByTestId('password-hint');
  await expect(hint).toContainText('Bitte lege ein neues Passwort fest');
  await hint.getByRole('link', { name: 'Passwort festlegen' }).click();
  await expect(page).toHaveURL(/\/settings\?tab=account/);
  await expect(page.getByTestId('account-password')).toBeVisible();

  const dismissed = page.waitForRequest('**/auth/password-hint/dismiss');
  await hint.getByRole('button').click();
  await dismissed;
  await expect(hint).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('account-password')).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test('no password hint for other accounts', async ({ adminPage: page }) => {
  await page.goto('/settings?tab=account');
  await expect(page.getByTestId('account-password')).toBeVisible();
  await expect(page.getByTestId('password-hint')).toHaveCount(0);
});
