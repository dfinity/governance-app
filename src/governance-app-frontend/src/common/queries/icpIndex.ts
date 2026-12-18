import { PAGINATION_LIMIT_TRANSACTIONS } from '@constants/extra';
import { QUERY_KEYS } from '@utils/query';
import { getIcpIndexCanister } from '@common/canisters';

import { CertifiedQuery } from './certified';

const getTransactions = async (
  accountIdentifier: string,
  maxResults: bigint,
  certified: boolean,
) => {
  const canister = await getIcpIndexCanister();

  return canister.getTransactions({ accountIdentifier, maxResults, certified });
};

type Transactions = Awaited<ReturnType<typeof getTransactions>>;

/**
 * The latest transactions of one account, for the accounts page.
 * The default window is the first page of the history dialog, so both views flag
 * the same address poisoning receives.
 */
export const icpIndexAccountTransactionsQuery = (
  accountIdentifier: string,
  maxResults = BigInt(PAGINATION_LIMIT_TRANSACTIONS),
): CertifiedQuery<Transactions> => ({
  queryKey: [QUERY_KEYS.ICP_INDEX.TRANSACTIONS, accountIdentifier, maxResults],
  queryFn: () => getTransactions(accountIdentifier, maxResults, false),
  updateFn: () => getTransactions(accountIdentifier, maxResults, true),
});
