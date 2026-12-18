import { IcpIndexDid } from '@icp-sdk/canisters/ledger/icp';
import { nonNullish } from '@dfinity/utils';

import { useNeuronAccountsIds } from '@features/account/hooks/useNeuronAccountsIds';
import { TransactionType } from '@features/account/types';
import { type AddressName, buildAddressNameMap } from '@features/account/utils/addressNames';
import { findSuspiciousTransactionIds } from '@features/account/utils/addressPoisoning';
import {
  detectTransactionType,
  getAmountE8s,
  getCounterparty,
} from '@features/transactions/utils/transactionType';

import { NANOSECONDS_IN_SECOND } from '@constants/extra';
import { useAddressBook } from '@hooks/addressBook/useAddressBook';
import { useIcpIndexAccountsTransactions } from '@hooks/icpIndex';
import { addressBookGetAccountIdentifier } from '@utils/addressBook';

import type { AccountMetadata, AccountTransaction } from '../types';
import { useHardwareWalletsMetadata } from './useHardwareWalletsMetadata';
import { useMainAccountMetadata } from './useMainAccountMetadata';
import { useSubaccountsMetadata } from './useSubaccountsMetadata';

const MAX_RECENT_TRANSACTIONS = 10;

function toAccountTransaction({
  tx,
  accountId,
  accountName,
  neuronAccountIds,
  addressNames,
  suspiciousIds,
}: {
  tx: IcpIndexDid.TransactionWithId;
  accountId: string;
  accountName: string;
  neuronAccountIds: Set<string>;
  addressNames: Map<string, AddressName>;
  suspiciousIds: Set<bigint>;
}): AccountTransaction | null {
  const { operation, created_at_time, timestamp: txTimestamp } = tx.transaction;
  const type = detectTransactionType(operation, accountId, neuronAccountIds);
  if (type === TransactionType.UNKNOWN) return null;

  const amountE8s = getAmountE8s(operation);
  if (amountE8s === null) return null;

  const nanos = created_at_time[0]?.timestamp_nanos ?? txTimestamp[0]?.timestamp_nanos ?? 0n;
  const timestampSeconds = Number(nanos / BigInt(NANOSECONDS_IN_SECOND));
  const counterparty = getCounterparty(operation, type);

  return {
    id: tx.id,
    type,
    amountE8s,
    timestamp: timestampSeconds,
    accountId,
    accountName,
    counterparty,
    counterpartyName: nonNullish(counterparty) ? addressNames.get(counterparty)?.name : undefined,
    suspicious: suspiciousIds.has(tx.id),
  };
}

/**
 * Fetches the most recent transactions across all user accounts (main, sub-accounts, Ledger device).
 * Transactions are merged, sorted by timestamp descending, and capped.
 */
export const useRecentTransactions = () => {
  const mainAccountMetadata = useMainAccountMetadata();
  const subaccountsMetadata = useSubaccountsMetadata();
  const hardwareWalletsMetadata = useHardwareWalletsMetadata();
  const { accountIds: neuronAccountIds } = useNeuronAccountsIds();
  const addressBookQuery = useAddressBook();
  const addressBookEntries = addressBookQuery.data?.response?.named_addresses ?? [];

  const accountsMetadata: AccountMetadata[] = mainAccountMetadata.data
    ? [mainAccountMetadata.data, ...subaccountsMetadata.data, ...hardwareWalletsMetadata.data]
    : [];

  const accountIds = accountsMetadata.map((a) => a.accountId);
  const transactionsQuery = useIcpIndexAccountsTransactions({
    accountIds,
    enabled: accountsMetadata.length > 0,
  });

  if (accountsMetadata.length === 0) {
    return { data: undefined, isLoading: transactionsQuery.isLoading };
  }

  const addressNames = buildAddressNameMap(accountsMetadata, addressBookEntries);
  const knownAccountIds = [
    ...accountIds,
    ...addressBookEntries
      .map((entry) => addressBookGetAccountIdentifier(entry.address))
      .filter(nonNullish),
  ];

  const results = accountsMetadata.map((meta) => {
    const transactions =
      transactionsQuery.byAccountId[meta.accountId]?.data?.response?.transactions ?? [];
    const suspiciousIds = findSuspiciousTransactionIds({
      accountId: meta.accountId,
      neuronAccountIds,
      transactions,
      knownAccountIds,
    });
    return transactions
      .map((tx) =>
        toAccountTransaction({
          tx,
          accountId: meta.accountId,
          accountName: meta.name,
          neuronAccountIds,
          addressNames,
          suspiciousIds,
        }),
      )
      .filter((tx): tx is AccountTransaction => tx !== null);
  });

  const data = results
    .flat()
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_RECENT_TRANSACTIONS);

  const isLoading =
    subaccountsMetadata.isLoading ||
    hardwareWalletsMetadata.isLoading ||
    addressBookQuery.isLoading ||
    transactionsQuery.isLoading;

  return { data, isLoading };
};
