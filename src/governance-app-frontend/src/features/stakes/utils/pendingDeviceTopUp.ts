import { PENDING_DEVICE_TOP_UP_STORAGE_KEY } from '@constants/extra';
import { createPendingRecords } from '@utils/pendingRecords';

/**
 * A top-up that the session or a Ledger device was asked to sign. Until the transfer is confirmed,
 * the record keeps the `createdAt` of the transaction: a lost reply or a late device signature can
 * hide a done transfer, and the same top-up sent again must be the same ledger transaction. Once
 * the transfer went through, the record waits for the neuron refresh, which needs the neuron id
 * only, so a later pass can run it.
 */
export type PendingDeviceTopUp = {
  /** The neuron id, as a decimal string. */
  neuronId: string;
  /** The amount in ICP, as typed. */
  amount: string;
  /** The `created_at_time` of the transfer, in nanoseconds, as a decimal string. */
  createdAt: string;
  /** True once the ledger confirmed the transfer. The refresh is still pending. */
  transferred: boolean;
  /**
   * True once a recovery pass refreshed the neuron after the ledger window of the transfer. The
   * record then waits only to warn the user before the same top-up is paid again.
   */
  refreshedAfterExpiry?: boolean;
  /** The Internet Identity principal that signs the transfer. Absent for a Ledger device. */
  sessionPrincipal?: string;
};

const records = createPendingRecords<PendingDeviceTopUp>(PENDING_DEVICE_TOP_UP_STORAGE_KEY);

/** Every top-up that waits for its refresh, by the key of the transfer. */
export const readAllPendingDeviceTopUps = records.readAll;

export const readPendingDeviceTopUp = records.read;

/** Records a top-up transfer until its refresh succeeds. */
export const writePendingDeviceTopUp = records.write;

/** Forgets the record of the key when it holds this `createdAt`. A newer record stays. */
export const clearPendingDeviceTopUp = (key: string, createdAt: string): void =>
  records.clear(key, (pending) => pending.createdAt === createdAt);
