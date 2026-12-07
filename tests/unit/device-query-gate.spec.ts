import { expect, test } from '@playwright/test';

import { deviceQueryEnabled } from '@/lib/device-query-gate';

test.describe('deviceQueryEnabled', () => {
  test('only for a hydrated, verified device', () => {
    expect(deviceQueryEnabled(true, 'verified')).toBe(true);
    expect(deviceQueryEnabled(false, 'verified')).toBe(false);
    expect(deviceQueryEnabled(true, 'pending')).toBe(false);
    expect(deviceQueryEnabled(true, 'blocked')).toBe(false);
    expect(deviceQueryEnabled(true, 'unpaired')).toBe(false);
    expect(deviceQueryEnabled(true, undefined)).toBe(false);
  });
});
