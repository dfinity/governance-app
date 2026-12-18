import { expect, test } from '@playwright/test';

import { stubLandingProposals } from './stubs/landingProposals';
import { openApp } from './utils/app';
import { login } from './utils/login';
import { takeSnapshot } from './utils/take-snapshot';

test('Successfully logs in', async ({ page }) => {
  // Emulate reduced motion preference to hide video and show static image
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await stubLandingProposals(page);
  await openApp({ page, url: '/' });
  await expect(page.getByTestId('login-btn')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '6 proposals are open for voting' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Update 100% of Cloud Engines to replica version 9d7a33f/ }),
  ).toBeVisible();

  await takeSnapshot({ page, label: 'login--signed-out' });
  await login({ page });
});
