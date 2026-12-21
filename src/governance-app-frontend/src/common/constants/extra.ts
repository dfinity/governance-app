import { CANISTER_ID_INTERNET_IDENTITY } from './canisterIds';

export const GIT_COMMIT = process.env.GIT_COMMIT;
export const BUILD_DATE = process.env.BUILD_DATE;

export const IS_LOCAL = process.env.DFX_NETWORK === 'local';
export const HOST = process.env.DFX_HOST;
export const NETWORK = `${IS_LOCAL ? 'http://' : 'https://'}${HOST}`;
// @TODO: Review this for the new domain
export const IS_TESTNET =
  IS_LOCAL && !(HOST?.includes('.icp-api.io') || HOST?.includes('.ic0.app'));

export const PAGINATION_LIMIT_PROPOSALS = 25;
// Somehow this one has a different limit in case of a certified request.
export const PAGINATION_LIMIT_TRANSACTIONS = 50;

export const E8S_PRECISION = 8;
export const E8S = 10 ** E8S_PRECISION;
export const E8Sn = BigInt(E8S);
export const U64_MAX = 2n ** 64n - 1n;

export const ICP_MIN_STAKE_AMOUNT = 1;
export const ICP_MIN_DISBURSE_MATURITY_AMOUNT = 1;
export const ICP_TRANSACTION_FEE = 0.0001;
export const ICP_TRANSACTION_FEE_E8S = ICP_TRANSACTION_FEE * E8S;
export const ICP_TRANSACTION_FEE_E8Sn = BigInt(ICP_TRANSACTION_FEE_E8S);
export const ICP_TRANSACTION_PROPAGATION_DELAY_MS = 2_000;
export const SUCCESS_AUTO_CLOSE_MS = 2_400;
export const DIALOG_RESET_DELAY_MS = 300;
// The backend gets a new ICP/USD rate from the XRC at this interval.
export const EXCHANGE_RATE_REFRESH_MS = 5 * 60 * 1_000;
// The backend adds one rate to the month history every two hours.
export const EXCHANGE_RATE_MONTH_HISTORY_REFRESH_MS = 60 * 60 * 1_000;
// The backend gets new USD to fiat rates from the XRC at this interval.
export const FIAT_EXCHANGE_RATES_REFRESH_MS = 60 * 60 * 1_000;
// A response without every fiat rate is fetched again at this interval.
// For example, the backend fills an empty cache right after an upgrade.
export const FIAT_EXCHANGE_RATES_RETRY_MS = 60 * 1_000;

export const VOTING_RESULTS_PRECISION = 6; // Number of digits after the decimal point.

// Time constants
export const MILLISECONDS_IN_SECOND = 1_000;
export const NANOSECONDS_IN_SECOND = 1_000_000_000;
export const SECONDS_IN_DAY = 60 * 60 * 24;
// Taking into account 1/4 of leap year
export const SECONDS_IN_YEAR = ((4 * 365 + 1) * SECONDS_IN_DAY) / 4;
export const SECONDS_IN_HALF_YEAR = SECONDS_IN_YEAR / 2;
export const SECONDS_IN_MONTH = SECONDS_IN_YEAR / 12;
export const SECONDS_IN_TWO_WEEKS = SECONDS_IN_DAY * 14;
export const SECONDS_IN_TWO_YEARS = SECONDS_IN_YEAR * 2;
export const SECONDS_IN_FOUR_YEARS = SECONDS_IN_YEAR * 4;
export const SECONDS_IN_EIGHT_YEARS = SECONDS_IN_YEAR * 8;
export const DAYS_IN_AVG_YEAR = 365.25;
// The governance canister mints the ICP 7 days after a maturity disbursement starts.
export const MATURITY_DISBURSEMENT_DELAY_SECONDS = SECONDS_IN_DAY * 7;

// NNS reward parameters
export const NNS_GENESIS_TIMESTAMP_SECONDS = 1_620_604_800; // May 10, 2021
export const NNS_INITIAL_REWARD_RATE = 0.1; // 10%
export const NNS_FINAL_REWARD_RATE = 0.05; // 5%
// Mission 70 contraction factor: scales the voting reward pool to match reduced inflation target.
// Derived from neuron population simulation.
export const POOL_REDUCTION_FACTOR = 0.6329;

// Neuron bonuses (Mission 70: quadratic dissolve delay bonus up to 3x over 2 years)
export const MAX_DISSOLVE_DELAY_BONUS = 2; // +200% (total multiplier = 1 + 2 = 3x at max dissolve delay)
export const MAX_AGE_BONUS = 0.25; // +25%

// 8-year gang bonus: 10% of snapshotted base, expires end of 2030
export const EIGHT_YEAR_GANG_BONUS_RATE = 0.1;
export const EIGHT_YEAR_GANG_BONUS_EXPIRY_SECONDS = 1_924_991_999; // 2030-12-31T23:59:59Z

// Local Storage Keys
export const WELCOME_MODAL_STORAGE_KEY = 'nns-welcome-modal-seen';
export const SHORTCUTS_SETTINGS_KEY = 'nns-shortcuts-settings';
/** Also read by `public/startup-v4.js` for the first paint. */
export const COMMAND_PALETTE_SETTINGS_KEY = 'nns-command-palette-settings';
export const COMMAND_PALETTE_RECENT_STORAGE_KEY = 'nns-command-palette-recent';
export const ADVANCED_FEATURES_STORAGE_KEY = 'nns-advanced-features';
export const SEEN_FEATURE_ANNOUNCEMENTS_STORAGE_KEY = 'nns-seen-feature-announcements';
export const THEME_STORAGE_KEY = 'nns-theme';
export const HIDE_BALANCES_KEY = 'nns-hide-balances';
/** Also read by `public/startup-v4.js` for the first paint. */
export const SIDEBAR_COLLAPSED_KEY = 'nns-sidebar-collapsed';
export const FIAT_CURRENCY_STORAGE_KEY = 'nns-fiat-currency';
export const FORECAST_PERIOD_STORAGE_KEY = 'nns-forecast-period';
export const PENDING_DEVICE_STAKE_STORAGE_KEY = 'nns-ledger-pending-stake';
export const PENDING_DEVICE_TOP_UP_STORAGE_KEY = 'nns-ledger-pending-top-up';
/** Set after an answer to the consent question, which is for all types. See `docs/NOTIFICATIONS.md`. */
export const NOTIFICATION_CONSENT_ASKED_KEY = 'nns-notification-consent-asked';
/** Set while the user has the deposit notifications turned off. Each type has its own key. */
export const DEPOSIT_NOTIFICATIONS_OFF_KEY = 'nns-deposit-notifications-off';
/** The ID of the last click on the deposits switch, in any tab. */
export const DEPOSIT_NOTIFICATIONS_CHOICE_KEY = 'nns-deposit-notifications-choice';

// External Links
export const DASHBOARD_URL = `https://dashboard.internetcomputer.org/neuron`;

const II_DOMAIN = IS_LOCAL ? `http://${CANISTER_ID_INTERNET_IDENTITY}.${HOST}` : 'https://id.ai';
export const II_AUTHORIZE_URL = `${II_DOMAIN}/authorize?feature_flag_min_guided_upgrade=true`;
export const II_MANAGE_URL = `${II_DOMAIN}/manage`;
export const II_DERIVATION_ORIGIN = IS_LOCAL ? null : 'https://nns.ic0.app';
// The Internet Identity backend, which mints the delegations. It has this ID locally too.
export const II_BACKEND_CANISTER_ID = 'rdmx6-jaaaa-aaaaa-aaadq-cai';
