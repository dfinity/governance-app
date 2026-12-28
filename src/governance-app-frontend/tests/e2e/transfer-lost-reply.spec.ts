import { expect, type Page, test } from '@playwright/test';

import { CANISTER_ID_ICP_LEDGER } from '@constants/canisterIds';

import { openApp } from './utils/app';
import { getIcps } from './utils/getIcps';
import { login } from './utils/login';
import { navigateTo } from './utils/navigate';

const DESTINATION = 'd4685b31b51450508aff0331584df7692a84467b680326f5c5f7d30ae711682f';
const UNCONFIRMED = /We could not confirm this payment/;

/**
 * The ledger gets each call, but the page never gets the reply, also for the retries of the agent.
 * So a transfer executes and the app cannot know it.
 */
const dropLedgerReplies = async (page: Page) => {
  const url = new RegExp(`/api/v\\d+/canister/${CANISTER_ID_ICP_LEDGER}/call$`);
  await page.route(url, async (route) => {
    await route.fetch();
    await route.abort('connectionreset');
  });

  return () => page.unroute(url);
};

const expectBalance = (page: Page, balance: RegExp) =>
  expect(page.getByTestId('available-balance-card').getByText(balance)).toBeVisible({
    timeout: 30000,
  });

const fillStakingWizard = async (page: Page) => {
  await page.getByTestId('staking-wizard-amount-input').fill('5');
  await page.getByTestId('staking-wizard-next-btn').click();
  await page.getByTestId('staking-wizard-next-btn').click();
  await page.getByTestId('staking-wizard-create-btn').click();
};

const sendFromOpenDialog = async (page: Page) => {
  await page.getByTestId('send-icp-destination-input').fill(DESTINATION);
  await page.getByTestId('send-icp-amount-input').fill('3');
  await page.getByTestId('send-icp-next-btn').click();
  await page.getByTestId('send-icp-confirm-btn').click();
};

test.describe('A transfer whose reply is lost', () => {
  test.beforeEach(async ({ page }) => {
    await openApp({ page });
    await login({ page });
    await getIcps(page, '10');
  });

  test('pays a stake once when the user tries again', async ({ page }) => {
    await navigateTo(page, 'neurons');
    await page.getByTestId('empty-neurons-state-open-staking-wizard-btn').click();
    const restoreReplies = await dropLedgerReplies(page);
    await fillStakingWizard(page);

    await expect(page.getByTestId('staking-wizard-transfer-unconfirmed')).toHaveText(UNCONFIRMED, {
      timeout: 60000,
    });
    await restoreReplies();
    await page.getByTestId('staking-wizard-retry-btn').click();

    await expect(page.getByTestId('staking-wizard-success')).toBeVisible({ timeout: 30000 });
    await page.getByTestId('staking-wizard-done-btn').click();
    await expect(page.getByTestId('neuron-card')).toHaveCount(1);
    await navigateTo(page, 'dashboard');
    await expectBalance(page, /^5\.00 ICP/);
  });

  test('sends a payment once, also after a page reload', async ({ page }) => {
    const restoreReplies = await dropLedgerReplies(page);
    await page.getByTestId('send-icp-btn').first().click();
    await sendFromOpenDialog(page);
    await expect(page.getByText(UNCONFIRMED).last()).toBeVisible({ timeout: 60000 });
    await restoreReplies();

    await page.reload();
    await expectBalance(page, /^7\.00 ICP/);
    // The URL keeps the dialog open after the reload.
    await sendFromOpenDialog(page);

    await expect(page.getByText('No second transfer was made').last()).toBeVisible({
      timeout: 30000,
    });
    await page.reload();
    await expectBalance(page, /^7\.00 ICP/);
  });
});
