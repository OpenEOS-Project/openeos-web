import { test, expect, type Page } from '@playwright/test';

/*
 * Register form up to the success screen. The API answer is mocked: the e2e
 * stack runs self-hosted, where self-registration is switched off.
 */
async function submitRegistration(
  page: Page,
  response: { status: number; json: unknown },
  beforeSubmit?: () => Promise<unknown>,
) {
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
  await beforeSubmit?.();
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

  test('sends the bot check values, the hidden field stays empty and unreachable', async ({ page }) => {
    let sent: Record<string, unknown> = {};
    page.on('request', (request) => {
      if (request.url().endsWith('/auth/register')) sent = request.postDataJSON();
    });
    await submitRegistration(page, { status: 201, json: { data: answer } });
    await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toBeVisible();
    expect(sent.remark).toBeUndefined();
    expect(sent.formFillMs).toEqual(expect.any(Number));
    expect(Number(sent.formFillMs)).toBeGreaterThan(0);

    await page.goto('/de/register');
    const trap = page.locator('input[name="remark"]');
    await expect(trap).toHaveAttribute('tabindex', '-1');
    await expect(trap).toHaveAttribute('autocomplete', 'off');
    await expect(trap).not.toBeInViewport();
    await expect(page.getByRole('textbox')).toHaveCount(1);
  });

  test('a filled hidden field reaches the API', async ({ page }) => {
    let sent: Record<string, unknown> = {};
    page.on('request', (request) => {
      if (request.url().endsWith('/auth/register')) sent = request.postDataJSON();
    });
    await submitRegistration(
      page,
      { status: 201, json: { data: answer } },
      async () => page.locator('input[name="remark"]').evaluate((el: HTMLInputElement) => (el.value = 'spam')),
    );
    await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toBeVisible();
    expect(sent.remark).toBe('spam');
  });

  test('a domain without mail leads back to the email field', async ({ page }) => {
    await submitRegistration(page, {
      status: 400,
      json: {
        error: { code: 'VALIDATION_ERROR', reason: 'EMAIL_DOMAIN_WITHOUT_MAIL', message: 'Domain ohne Mail' },
      },
    });
    const field = page.locator('.auth-field', { hasText: 'E-Mail' });
    await expect(field).toContainText('Unter dieser Domain kommen keine E-Mails an.');
    await expect(page.getByLabel('E-Mail')).toHaveValue('helga@example.com');
  });

  test('a form sent too fast can be sent again', async ({ page }) => {
    await submitRegistration(page, {
      status: 400,
      json: { error: { code: 'VALIDATION_ERROR', reason: 'REGISTRATION_TOO_FAST', message: 'Zu schnell' } },
    });
    await expect(page.locator('.auth-form__error')).toContainText('Bitte schick das Formular noch einmal ab.');
    await page.route('**/auth/register', (route) => route.fulfill({ status: 201, json: { data: answer } }));
    await page.getByRole('button', { name: 'Konto erstellen' }).click();
    await expect(page.getByRole('heading', { name: 'Fast geschafft!' })).toBeVisible();
  });
});
