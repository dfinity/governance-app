import { nowInBigIntNanoSeconds } from '@dfinity/utils';

import { NANOSECONDS_IN_SECOND, SECONDS_IN_DAY } from '@constants/extra';

// The ledger detects a duplicate only for a `created_at_time` of the last 24 hours.
// The browser clock can differ from the ledger clock, so one hour more passes before a transfer
// counts as expired.
const EXPIRY_NANOS = BigInt(SECONDS_IN_DAY + 60 * 60) * BigInt(NANOSECONDS_IN_SECOND);

/** True if the ledger surely does not accept a transfer with this `createdAt` any more. */
export const isTransferExpired = (createdAt: bigint): boolean =>
  nowInBigIntNanoSeconds() - createdAt > EXPIRY_NANOS;

/**
 * Records of transfers that are not finished, in one `localStorage` item. They survive a page
 * reload, and all tabs share them.
 */
export const createPendingRecords = <T>(storageKey: string) => {
  type Store = Record<string, T>;

  // The records written in this page session that the storage did not take. `localStorage` can
  // be full or blocked; the session copy still protects against a second transfer until the page
  // closes. A successful write empties it, so a newer record from another tab is not hidden.
  const session = new Map<string, T | null>();

  const readStorage = (): Store => {
    try {
      const value = localStorage.getItem(storageKey);
      const parsed: unknown = value === null ? {} : JSON.parse(value);

      return typeof parsed === 'object' && parsed !== null ? (parsed as Store) : {};
    } catch {
      return {};
    }
  };

  const writeStorage = (store: Store): boolean => {
    try {
      if (Object.keys(store).length === 0) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(store));
      session.clear();

      return true;
    } catch {
      // Storage can be full or blocked. The session copy keeps the record until the page closes.
      return false;
    }
  };

  const readAll = (): Store => {
    const store = readStorage();
    session.forEach((record, key) => {
      if (record === null) delete store[key];
      else store[key] = record;
    });

    return store;
  };

  return {
    readAll,
    read: (key: string): T | undefined => readAll()[key],
    /** Returns false when the storage did not take the record, so a page reload loses it. */
    write: (key: string, record: T): boolean => {
      session.set(key, record);

      return writeStorage({ ...readAll(), [key]: record });
    },
    /** Forgets the record of the key when `matches` accepts it. A newer record stays. */
    clear: (key: string, matches: (record: T) => boolean): void => {
      const store = readAll();
      if (store[key] === undefined || !matches(store[key])) return;
      session.set(key, null);
      delete store[key];
      writeStorage(store);
    },
  };
};
