import { hashValue } from '@icp-sdk/core/agent';
import { uint8ArrayToHexString } from '@dfinity/utils';

import { PENDING_SEND_STORAGE_KEY } from '@constants/extra';
import { createPendingRecords, isTransferExpired } from '@utils/pendingRecords';

// The `createdAt` of each unsettled transfer, in nanoseconds, as a decimal string.
const records = createPendingRecords<string>(PENDING_SEND_STORAGE_KEY);

/** A hash of the values that the ledger compares, so the storage holds no payment details. */
export const toPendingSendKey = (values: string[]): string =>
  uint8ArrayToHexString(hashValue(JSON.stringify(values)));

/** The `createdAt` to use again for this payment. The ledger refuses an expired one. */
export const readPendingSend = (key: string): bigint | undefined => {
  const createdAt = records.read(key);
  if (createdAt === undefined || isTransferExpired(BigInt(createdAt))) return undefined;

  return BigInt(createdAt);
};

/** Records a transfer until its outcome is known, and forgets the expired ones. */
export const writePendingSend = (key: string, createdAt: bigint): void => {
  Object.entries(records.readAll()).forEach(([other, value]) => {
    if (isTransferExpired(BigInt(value))) records.clear(other, () => true);
  });
  records.write(key, createdAt.toString());
};

/** Forgets the record of the key when it holds this `createdAt`. A newer record stays. */
export const clearPendingSend = (key: string, createdAt: bigint): void =>
  records.clear(key, (value) => value === createdAt.toString());
