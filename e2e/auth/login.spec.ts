import type { Page } from '@playwright/test';

import { test, expect } from '../fixtures/test';
import { LoginPage } from '../pages/login.page';
import { TEST_ADMIN } from '../fixtures/test-data';

const REFUSED = /Anmeldung nicht möglich\. Prüfe E-Mail und Passwort/;

async function withEmailEnabled(page: Page, emailEnabled: boolean) {
  await page.route(/\/setup\/status$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    json.data = { ...json.data, deployment: { ...json.data?.deployment, emailEnabled } };
    await route.fulfill({ response, json });
  });
}

test.describe('Login', () => {
  let loginPage: LoginPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    await loginPage.goto();
  });

  test('shows the password form first on a self-hosted install', async () => {
    await expect(loginPage.emailInput).toBeVisible();
    await expect(loginPage.passwordInput).toBeVisible();
    await expect(loginPage.submitButton).toBeEnabled();
  });

  test('successful login redirects to dashboard', async ({ page }) => {
    await loginPage.login(TEST_ADMIN.email, TEST_ADMIN.password);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  });

  test('login returns to the page that asked for it', async ({ page }) => {
    await page.goto('/events');
    await expect(page).toHaveURL(/\/login\?redirect=/);
    await loginPage.login(TEST_ADMIN.email, TEST_ADMIN.password);
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('heading', { name: 'Veranstaltungen', level: 1 })).toBeVisible();
  });

  test('failed login shows error message', async ({ page }) => {
    await loginPage.login('niemand@openeos.local', 'falschesPasswort1!');
    await expect(page.getByText(REFUSED)).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('wrong password for an existing account is rejected', async ({ page }) => {
    await loginPage.login(TEST_ADMIN.email, 'falschesPasswort1!');
    await expect(page.getByText(REFUSED)).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('empty email does not log in', async ({ page }) => {
    await loginPage.passwordInput.fill('irgendwas');
    await loginPage.submitButton.click();
    await expect(page.locator('.auth-form__error')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('empty password does not log in', async ({ page }) => {
    await loginPage.emailInput.fill(TEST_ADMIN.email);
    await loginPage.submitButton.click();
    await expect(page.locator('.auth-form__error')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  // Neue API: immer INVALID_CREDENTIALS. Aeltere: je nach Konto ein anderer
  // Code — die Maske zeigt trotzdem immer dasselbe.
  for (const [status, code] of [
    [401, 'INVALID_CREDENTIALS'],
    [401, 'ACCOUNT_LOCKED'],
    [401, 'PASSWORD_LOGIN_UNAVAILABLE'],
    [403, 'EMAIL_NOT_VERIFIED'],
  ] as const) {
    test(`refused login offers the login link (${code})`, async ({ page }) => {
      await withEmailEnabled(page, true);
      await page.route('**/auth/login', (route) =>
        route.fulfill({ status, json: { error: { code, message: 'x', params: { minutes: 15 } } } }),
      );
      let requested: unknown;
      await page.route('**/auth/magic-link/request', (route) => {
        requested = route.request().postDataJSON();
        return route.fulfill({ status: 200, json: { data: { message: 'ok' } } });
      });
      await loginPage.goto();
      await loginPage.login('helga@example.com', 'falschesPasswort1!');
      await expect(page.locator('.auth-form__error')).toHaveText(
        'Anmeldung nicht möglich. Prüfe E-Mail und Passwort oder lass dir einen Anmeldelink schicken.',
      );
      await expect(page.getByText('Neues Konto? Bestätige zuerst deine E-Mail-Adresse')).toBeVisible();
      await page.getByRole('button', { name: 'Anmeldelink senden' }).click();
      await expect(page.getByText('ist der Link unterwegs')).toBeVisible();
      expect(requested).toEqual({ email: 'helga@example.com' });
    });
  }

  // Ob die Maske Mail-Wege anbietet, haengt an emailEnabled aus
  // /setup/status. Die API der CI laeuft ohne Mailserver; beide Faelle
  // werden deshalb ausdruecklich vorgegeben statt vom Testaufbau geerbt.
  test('forgot password link navigates to forgot password page', async ({ page }) => {
    await withEmailEnabled(page, true);
    await loginPage.goto();
    await loginPage.forgotPasswordLink.click();
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  test('hides mail-based sign-in without a mail server', async ({ page }) => {
    await withEmailEnabled(page, false);
    await loginPage.goto();
    await expect(loginPage.passwordInput).toBeVisible();
    await expect(loginPage.forgotPasswordLink).toHaveCount(0);
    await loginPage.login('niemand@openeos.local', 'falschesPasswort1!');
    await expect(page.getByText('wende dich an deine Administration')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anmeldelink senden' })).toHaveCount(0);
  });

  // Ersetzt den frueheren Test "register link navigates to register page":
  // eigenstaendig ist die Selbstregistrierung abgeschaltet, Konten legt die
  // Mitgliederverwaltung an. Der Link darf dort gar nicht erscheinen.
  test('offers no self-registration on a self-hosted install', async ({ page }) => {
    await expect(loginPage.emailInput).toBeVisible();
    await expect(page.getByRole('link', { name: /registrieren/i })).toHaveCount(0);
  });

  test('offers device pairing for POS and display', async ({ page }) => {
    await expect(page.getByRole('link', { name: /Kassen-Terminal/ })).toHaveAttribute(
      'href',
      '/device/pair?type=pos',
    );
    await expect(page.getByRole('link', { name: /Monitor/ })).toHaveAttribute(
      'href',
      '/device/pair?type=display',
    );
  });

  test('supports English locale', async ({ page }) => {
    await page.goto('/en/login');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  });
});
