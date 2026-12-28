import { PENDING_DEVICE_STAKE_STORAGE_KEY } from '@constants/extra';
import { createPendingRecords } from '@utils/pendingRecords';

/**
 * A stake transfer that a Ledger device signed and that the app did not claim yet.
 * The memo and the device principal name the governance sub-account that holds the ICP.
 */
export type PendingDeviceStake = {
  /** The transfer memo, as a decimal string. */
  memo: string;
  /** The amount in ICP, as typed in the wizard. */
  amount: string;
};

const records = createPendingRecords<PendingDeviceStake>(PENDING_DEVICE_STAKE_STORAGE_KEY);

/** Every unclaimed stake, by device principal. */
export const readAllPendingDeviceStakes = records.readAll;

/** The unclaimed stake of the device, if any. */
export const readPendingDeviceStake = records.read;

/** Records a stake transfer until its claim succeeds. One per device. */
export const writePendingDeviceStake = records.write;

/** Forgets the record of the device when it holds this memo. A newer record stays. */
export const clearPendingDeviceStake = (principal: string, memo: string): void =>
  records.clear(principal, (pending) => pending.memo === memo);
