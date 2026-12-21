import { test, expect, type Page } from '@playwright/test';

/*
 * Register form up to the success screen. The API answer is mocked: the e2e
 * stack runs self-hosted, where self-registration is switched off.
 */
async function submitRegistration(page: Page, response: { status: number; json: unknown }) {
  await page.route('**/auth/register', (route) => route.fulfill(response));
  await page.goto('/de/register');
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
}

const answer = {
  requiresEmailVerification: true,
  magicLinkSent: true,
  message: 'ok',
};

test.describe('Register', () => {
  for (const [name, data] of [
    ['current', answer],
    ['older (with user)', { ...answer, user: { id: 'u1', email: 'helga@example.com' } }],
  ] as const) {
    test(`success screen covers new and existing accounts, ${name} API answer`, async ({ page }) => {
      await submitRegistration(page, { status: 201, json: { data } });
      await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toBeVisible();
      await expect(page.getByText('Anmeldelink an helga@example.com')).toBeVisible();
      await expect(
        page.getByText('Du hast schon ein Konto? Dann findest du in der Mail den Weg zur Anmeldung.'),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Zur Anmeldung' })).toBeVisible();
    });
  }

  test('shows an error from the API and stays on the form', async ({ page }) => {
    await submitRegistration(page, {
      status: 409,
      json: { error: { code: 'USER_EXISTS', message: 'Konto vorhanden' } },
    });
    await expect(page.locator('.auth-form__error')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toHaveCount(0);
  });
});
