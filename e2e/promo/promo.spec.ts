import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';

/**
 * Aktionslinks. Die Suite läuft gegen eine eigenständige Installation, in der
 * es Aktionen nicht gibt; gehosteter Betrieb und die Antworten der API werden
 * vorgetäuscht.
 */

const CODE = 'sommer-2027';

const offer = {
  partnerName: 'Beispielpartner',
  percent: 30,
  durationMonths: 12,
  redeemableUntil: '2099-12-31',
  newCustomersOnly: true,
  pricePerDay: 25,
  discountedPricePerDay: 17.5,
  monthlyCap: 149,
  discountedMonthlyCap: 104.3,
  currency: 'EUR',
};

async function pretendHosted(page: Page) {
  await page.route(/\/setup\/status$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data = { ...json.data, deployment: { mode: 'saas', billingEnabled: true, multiTenant: true } };
    await route.fulfill({ response, json });
  });
}

const mockOffer = (page: Page, value: typeof offer | null) =>
  page.route(new RegExp(`/api/promo/${CODE}$`), (route) =>
    route.fulfill({ json: { data: { available: value !== null, offer: value } } }),
  );

test.describe('Promotion link', () => {
  test('shows the offer and leads to the registration with the code', async ({ page }) => {
    await pretendHosted(page);
    await mockOffer(page, offer);
    await page.goto(`/aktion/${CODE}`);

    await expect(page.getByRole('heading', { name: '30 % Rabatt für 12 Monate' })).toBeVisible();
    // Öffentliche Seite: Quellcode-Link nur bei eigener SOURCE_URL.
    await expect(page.getByRole('link', { name: /Quellcode/ })).toHaveCount(0);
    const details = page.getByTestId('promo-offer');
    await expect(details).toContainText('17,50 € statt 25,00 €');
    await expect(details).toContainText('104,30 € statt 149,00 €');
    await expect(details).toContainText('Einlösbar bis einschließlich 31.12.2099');
    await expect(page.getByRole('link', { name: 'Ich habe schon ein Konto' })).toHaveAttribute(
      'href',
      `/login?redirect=${encodeURIComponent(`/aktion/${CODE}`)}`,
    );

    let sent: Record<string, unknown> | undefined;
    await page.route('**/auth/register', (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: { data: { requiresEmailVerification: true, magicLinkSent: true, message: 'ok' } },
      });
    });
    await page.getByRole('link', { name: 'Kostenlos registrieren' }).click();
    await expect(page.getByTestId('register-promo')).toContainText('30 % Rabatt für 12 Monate');

    const next = page.getByRole('button', { name: 'Weiter', exact: true });
    await page.getByLabel('E-Mail').fill('helga@example.com');
    await next.click();
    await page.getByLabel('Vorname').fill('Helga');
    await page.getByLabel('Nachname').fill('Beispiel');
    await next.click();
    await page.locator('.auth-field input').first().fill('Musikverein Beispiel');
    await page.locator('.auth-field select').selectOption('DE');
    await next.click();
    await page.getByTestId('register-confirm-business').getByRole('checkbox').check();
    await page.getByTestId('register-accept-terms').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Konto erstellen' }).click();
    await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toBeVisible();
    expect(sent?.promoCode).toBe(CODE);
  });

  test('unavailable code: neutral page with normal registration', async ({ page }) => {
    await pretendHosted(page);
    await mockOffer(page, null);
    await page.goto(`/en/aktion/${CODE}`);
    await expect(page.getByRole('heading', { name: 'This promotion isn’t available' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign up for free' })).toHaveAttribute('href', '/en/register');
  });

  test('signed in: choose an organization and confirm', async ({ adminPage: page }) => {
    await pretendHosted(page);
    await mockOffer(page, offer);
    await page.route(new RegExp(`/promo/${CODE}/organizations$`), (route) =>
      route.fulfill({
        json: {
          data: [
            { id: 'o1', name: 'Musikverein A', status: 'eligible' },
            { id: 'o2', name: 'Musikverein B', status: 'eligible' },
            { id: 'o3', name: 'Musikverein C', status: 'new_customers_only' },
          ],
        },
      }),
    );
    let redeemed: string | null = null;
    await page.route(/\/organizations\/[^/]+\/promo-redemption$/, (route) => {
      redeemed = route.request().url();
      return route.fulfill({ status: 201, json: { data: { percent: 30, validUntil: '2028-06-15' } } });
    });
    await page.goto(`/aktion/${CODE}`);

    const confirm = page.getByRole('button', { name: '30 % Rabatt einlösen' });
    await expect(confirm).toBeDisabled();
    await expect(page.getByRole('radio', { name: /Musikverein C/ })).toBeDisabled();
    await expect(page.getByText('Hat schon eine Veranstaltung bezahlt.')).toBeVisible();
    await page.getByRole('radio', { name: 'Musikverein B' }).check();
    await confirm.click();
    await expect(page.getByTestId('promo-redeemed')).toContainText('Musikverein B bekommt 30 % Rabatt');
    await expect(page.getByTestId('promo-redeemed')).toContainText('15.06.2028');
    expect(redeemed).toContain('/organizations/o2/');
  });

  test('self-hosted installation: page does not exist', async ({ page }) => {
    await page.goto(`/aktion/${CODE}`);
    await expect(page.getByTestId('promo-offer')).toHaveCount(0);
    await expect(page.getByTestId('promo-unavailable')).toHaveCount(0);
    await expect(page.getByText('404').first()).toBeVisible();
  });
});

test.describe('Promotions in the super admin area', () => {
  const campaign = {
    id: 'c1',
    name: 'Partner Sommer',
    partnerName: 'Beispielpartner',
    code: CODE,
    percent: 30,
    durationMonths: 12,
    redeemableUntil: null,
    maxRedemptions: 100,
    isActive: true,
    newCustomersOnly: true,
    redemptions: 1,
    createdAt: '2027-01-01T10:00:00.000Z',
  };

  async function asSuperAdmin(page: Page) {
    await pretendHosted(page);
    await page.route(/\/auth\/me$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.data.user.isSuperAdmin = true;
      // Ohne Land läge die Pflichtfrage danach über der Seite.
      for (const { organization } of json.data.user.userOrganizations) organization.country = 'DE';
      await route.fulfill({ response, json });
    });
  }

  test('create a campaign with a generated code', async ({ adminPage: page }) => {
    await asSuperAdmin(page);
    let created: Record<string, unknown> | undefined;
    await page.route(/\/api\/admin\/promo-campaigns$/, (route) => {
      if (route.request().method() === 'POST') {
        created = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { data: campaign } });
      }
      return route.fulfill({ json: { data: created ? [campaign] : [] } });
    });
    await page.goto('/admin/promo-campaigns');
    await page.getByRole('button', { name: 'Aktion anlegen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Interner Name').fill('Partner Sommer');
    await dialog.getByLabel('Name des Partners').fill('Beispielpartner');
    await dialog.getByLabel('Rabatt in Prozent').fill('30');
    await dialog.getByRole('button', { name: 'Anlegen' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Partner Sommer')).toBeVisible();
    await expect(page.getByText('1 von 100')).toBeVisible();
    expect(created).toEqual({
      name: 'Partner Sommer',
      partnerName: 'Beispielpartner',
      percent: 30,
      durationMonths: 12,
      redeemableUntil: null,
      maxRedemptions: null,
      newCustomersOnly: true,
      isActive: true,
    });
  });

  test('redemptions: duplicate hint and taking the discount back', async ({ adminPage: page }) => {
    await asSuperAdmin(page);
    let revoked = false;
    await page.route(/\/api\/admin\/promo-campaigns$/, (route) => route.fulfill({ json: { data: [campaign] } }));
    await page.route(/\/api\/admin\/promo-campaigns\/c1\/redemptions$/, (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: 'r1',
              createdAt: '2027-01-02T10:00:00.000Z',
              percent: 30,
              validUntil: '2028-01-02',
              status: revoked ? 'revoked' : 'active',
              revokedAt: null,
              organization: { id: 'o1', name: 'Musikverein A', deleted: false },
              possibleDuplicates: [{ id: 'o2', name: 'MV A e.V.', reason: 'tax_number', redeemed: false }],
            },
          ],
        },
      }),
    );
    await page.route(/\/admin\/organizations\/o1\/discount$/, (route) => {
      revoked = route.request().method() === 'DELETE';
      return route.fulfill({ json: { data: {} } });
    });
    await page.goto('/admin/promo-campaigns/c1');
    const hint = page.getByTestId('promo-duplicate').filter({ visible: true });
    await expect(hint).toContainText('Diesen Verein gibt es vermutlich schon');
    await expect(hint).toContainText('Gleiche Steuernummer: MV A e.V.');
    await page.getByRole('button', { name: 'Rabatt zurücknehmen' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rabatt zurücknehmen' }).click();
    await expect(page.getByText('Zurückgenommen', { exact: true })).toBeVisible();
    expect(revoked).toBe(true);
  });
});
