import { expect, test } from '@playwright/test';

import { safeRedirectPath } from '@/lib/safe-redirect';

test('eigene Pfade bleiben samt Suche und Anker erhalten', () => {
  expect(safeRedirectPath('/events')).toBe('/events');
  expect(safeRedirectPath('/devices/verify?code=AB12#x')).toBe('/devices/verify?code=AB12#x');
  expect(safeRedirectPath('%2Finvitations%2Fabc')).toBe('/invitations/abc');
  expect(safeRedirectPath('/en/aktion/partner')).toBe('/en/aktion/partner');
});

test('ohne Ziel geht es zum Dashboard', () => {
  expect(safeRedirectPath(null)).toBe('/dashboard');
  expect(safeRedirectPath('')).toBe('/dashboard');
});

for (const value of [
  'https://evil.example',
  '//evil.example',
  '%2F%2Fevil.example',
  '/\\evil.example',
  '/%5Cevil.example',
  '/\t/evil.example',
  '/%09/evil.example',
  '/x/..//evil.example',
  '/.//evil.example',
  '/%2e%2e//evil.example',
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  ' javascript:alert(1)',
  '%6Aavascript:alert(1)',
  'data:text/html,x',
  'events',
  '%',
]) {
  test(`fremdes oder kaputtes Ziel wird verworfen: ${JSON.stringify(value)}`, () => {
    expect(safeRedirectPath(value)).toBe('/dashboard');
  });
}
