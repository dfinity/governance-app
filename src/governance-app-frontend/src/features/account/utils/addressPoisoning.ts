/**
 * Address poisoning detection utilities.
 *
 * Address poisoning is an attack where a malicious actor sends very small
 * transactions from an address that visually resembles one the user controls
 * or frequently transacts with (matching prefix and suffix). The goal is to
 * trick the user into copying the attacker's address from their transaction
 * history and accidentally sending funds to it.
 */

import { IcpIndexDid } from '@icp-sdk/canisters/ledger/icp';

import { detectTransactionType } from '@features/transactions/utils/transactionType';

import { TransactionType } from '../types';

const PREFIX_MATCH_LENGTH = 4;
const SUFFIX_MATCH_LENGTH = 2;
const SMALL_AMOUNT_THRESHOLD_E8S = 100_000n;

const isAddressSimilar = (address: string, trustedAddress: string): boolean => {
  if (address === trustedAddress) return false;

  return (
    address.slice(0, PREFIX_MATCH_LENGTH) === trustedAddress.slice(0, PREFIX_MATCH_LENGTH) &&
    address.slice(-SUFFIX_MATCH_LENGTH) === trustedAddress.slice(-SUFFIX_MATCH_LENGTH)
  );
};

/**
 * Determines whether an incoming transaction looks like an address-poisoning
 * attempt.
 *
 * A transaction is flagged when **both** conditions hold:
 * 1. The transferred amount is very small (≤ 0.001 ICP).
 * 2. The sender address is visually similar (but not identical) to any address
 *    the user is known to control or have previously transacted with.
 */
export const isSuspiciousAddress = (
  address: string,
  amountE8s: bigint,
  trustedAddresses: Set<string>,
): boolean => {
  if (amountE8s > SMALL_AMOUNT_THRESHOLD_E8S) return false;
  // A trusted address is never suspicious, even when another trusted address looks like it.
  if (trustedAddresses.has(address)) return false;

  for (const trusted of trustedAddresses) {
    if (isAddressSimilar(address, trusted)) return true;
  }

  return false;
};

/**
 * Builds the set of "trusted" addresses from the user's transaction history.
 *
 * Trusted means any address the user owns or has intentionally interacted with:
 * - The user's own account identifier.
 * - Neuron sub-account identifiers (controlled by the user).
 * - Known account identifiers: address book entries and the user's other accounts.
 * - Destination addresses from outgoing (SEND) transactions (any amount).
 * - Source addresses from incoming (RECEIVE) transactions whose amount exceeds
 *   the poisoning threshold (small incoming transfers are excluded to avoid
 *   poisoning addresses polluting the trusted set).
 *
 * **Limitation:** Only transactions provided in `transactions` are considered.
 * When used with paginated data, recipients from pages not yet fetched won't
 * be included. Detection improves as more pages are loaded.
 */
export const buildTrustedAddresses = (
  userAccountId: string,
  neuronAccountIds: Set<string>,
  transactions: Array<IcpIndexDid.Transaction>,
  knownAccountIds: Iterable<string> = [],
): Set<string> => {
  const trusted = new Set<string>([userAccountId, ...neuronAccountIds, ...knownAccountIds]);

  for (const tx of transactions) {
    if (!('Transfer' in tx.operation)) continue;

    const { from, to, amount } = tx.operation.Transfer;

    if (from === userAccountId) {
      trusted.add(to);
    } else if (to === userAccountId && amount.e8s > SMALL_AMOUNT_THRESHOLD_E8S) {
      trusted.add(from);
    }
  }

  return trusted;
};

/**
 * Finds the incoming transactions of one account that look like address
 * poisoning. The trusted set comes from the same transactions, so the result
 * has the limitation of `buildTrustedAddresses`: only loaded history counts.
 */
export const findSuspiciousTransactionIds = ({
  accountId,
  neuronAccountIds,
  transactions,
  knownAccountIds,
}: {
  accountId: string;
  neuronAccountIds: Set<string>;
  transactions: Array<IcpIndexDid.TransactionWithId>;
  knownAccountIds: Iterable<string>;
}): Set<bigint> => {
  const trusted = buildTrustedAddresses(
    accountId,
    neuronAccountIds,
    transactions.map((tx) => tx.transaction),
    knownAccountIds,
  );

  const suspicious = new Set<bigint>();
  for (const { id, transaction } of transactions) {
    const { operation } = transaction;
    if (!('Transfer' in operation)) continue;
    if (detectTransactionType(operation, accountId, neuronAccountIds) !== TransactionType.RECEIVE)
      continue;
    if (isSuspiciousAddress(operation.Transfer.from, operation.Transfer.amount.e8s, trusted)) {
      suspicious.add(id);
    }
  }
  return suspicious;
};
