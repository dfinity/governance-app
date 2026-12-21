import i18n from '@/i18n/config';

import { warningNotification } from './notification';
import { stringifyAll } from './string';

const ICP_LEDGER = {
  ACCOUNT_BALANCE: 'icpLedgerAccountBalance',
  METADATA: 'icpLedgerMetadata',
};

const NNS_GOVERNANCE = {
  ECONOMICS: 'nnsGovernanceEconomics',
  ENGAGEMENT: 'nnsGovernanceEngagement',
  KNOWN_NEURONS: 'nnsGovernanceKnownNeurons',
  KNOWN_NEURON_BALLOTS: 'nnsGovernanceKnownNeuronBallots',
  LATEST_REWARD_EVENT: 'nnsGovernanceLatestRewardEvent',
  MATURITY_MODULATION: 'nnsGovernanceMaturityModulation',
  METRICS: 'nnsGovernanceMetrics',
  NEURONS: 'nnsGovernanceNeurons',
  DEVICE_NEURONS: 'nnsGovernanceDeviceNeurons',
  PROPOSAL: 'nnsGovernanceProposal',
  PROPOSAL_LIVE_TALLY: 'nnsGovernanceProposalLiveTally',
  PROPOSALS: 'nnsGovernanceProposals',
  ALL_PROPOSALS: 'nnsGovernanceAllProposals',
};

const ICP_INDEX = {
  TRANSACTIONS: 'icpIndexTransactions',
  TRANSACTIONS_POLLING: 'icpIndexTransactionsPolling',
};

const EXTERNAL_SERVICES = {
  ICP_SWAP_PRICES: 'icpSwapPrices',
};

const NNS_DAPP = {
  ACCOUNT: 'nnsDappAccount',
};

const GOVERNANCE_APP_BACKEND = {
  ADDRESS_BOOK: 'governanceAppBackendAddressBook',
  EXCHANGE_RATE: 'governanceAppBackendExchangeRate',
  EXCHANGE_RATE_HISTORY: 'governanceAppBackendExchangeRateHistory',
  EXCHANGE_RATE_MONTH_HISTORY: 'governanceAppBackendExchangeRateMonthHistory',
  FIAT_EXCHANGE_RATES: 'governanceAppBackendFiatExchangeRates',
  DEPOSIT_NOTIFICATIONS: 'governanceAppBackendDepositNotifications',
};

const INTERNET_IDENTITY = {
  NOTIFICATION_CONSENT: 'internetIdentityNotificationConsent',
};

const SPAM_FILTER = {
  NON_CONSTRUCTIVE_PROPOSAL_IDS: 'spamFilterNonConstructiveProposalIds',
  SPAM_CHECK: 'spamFilterSpamCheck',
};

const REPORTS = {
  YEAR_SUMMARY: 'reportsYearSummary',
};

const DASHBOARD_COLLECTOR = {
  TALLY_HISTORY: 'dashboardCollectorTallyHistory',
};

export const QUERY_KEYS = {
  ICP_LEDGER,
  NNS_GOVERNANCE,
  NNS_DAPP,
  ICP_INDEX,
  EXTERNAL_SERVICES,
  GOVERNANCE_APP_BACKEND,
  INTERNET_IDENTITY,
  SPAM_FILTER,
  DASHBOARD_COLLECTOR,
  REPORTS,
};

export const stringifyKeys = (keys: readonly unknown[]) => {
  return keys.map((k) => {
    if (typeof k === 'object' && k !== null) {
      return stringifyAll(k);
    }

    if (typeof k === 'bigint' || typeof k === 'number') {
      return k.toString();
    }

    return k;
  });
};

/**
 * Error handler for failed query invalidation.
 * Logs the error and shows a toast notification.
 */
export const failedRefresh = (err: unknown) => {
  console.error('Failed to refresh data:', err);
  warningNotification({
    description: i18n.t(($) => $.common.refreshFailed),
  });
};
