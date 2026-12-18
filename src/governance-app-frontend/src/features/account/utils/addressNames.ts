import type { NamedAddress } from '@declarations/governance-app-backend/backend.did';

import { addressBookGetAddressKeys } from '@utils/addressBook';

export type AddressName = { name: string; source: 'account' | 'addressBook' };

/**
 * Maps an account identifier to the name the user gave it: one of their own
 * accounts first, then an address book entry. The index reports an ICRC-1
 * counterparty by its account identifier, so an ICRC-1 entry is keyed on both
 * the saved text and the derived identifier. The first name for a key wins.
 */
export const buildAddressNameMap = (
  accounts: Array<{ accountId: string; name: string }>,
  addressBookEntries: Array<NamedAddress>,
): Map<string, AddressName> => {
  const names = new Map<string, AddressName>();
  for (const account of accounts) {
    if (!names.has(account.accountId)) {
      names.set(account.accountId, { name: account.name, source: 'account' });
    }
  }
  for (const entry of addressBookEntries) {
    for (const key of addressBookGetAddressKeys(entry.address)) {
      if (!names.has(key)) names.set(key, { name: entry.name, source: 'addressBook' });
    }
  }
  return names;
};
