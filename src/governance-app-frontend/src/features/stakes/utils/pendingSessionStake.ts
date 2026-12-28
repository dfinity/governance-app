import { PENDING_SESSION_STAKE_STORAGE_KEY } from '@constants/extra';
import { createPendingRecords } from '@utils/pendingRecords';

/**
 * A stake transfer that the Internet Identity session sent and that the app did not claim yet.
 * The same stake sent again uses the same memo and `createdAt`, so the ledger detects a duplicate.
 */
export type PendingSessionStake = {
  /** The principal that signs the transfer and controls the neuron. */
  principal: string;
  /** The amount in ICP, as typed in the wizard. */
  amount: string;
  /** The bytes of the source sub-account, joined with commas. Empty for the main account. */
  fromSubAccount: string;
  /** The `created_at_time` of the transfer, in nanoseconds, as a decimal string. */
  createdAt: string;
};

const records = createPendingRecords<PendingSessionStake>(PENDING_SESSION_STAKE_STORAGE_KEY);

/** Every unclaimed stake, by transfer memo (a decimal string). */
export const readAllPendingSessionStakes = records.readAll;

/** Records a stake transfer until its claim succeeds. */
export const writePendingSessionStake = records.write;

export const clearPendingSessionStake = (memo: string): void => records.clear(memo, () => true);

/** The unclaimed stake with the same source and amount, with its memo, if any. */
export const findPendingSessionStake = ({
  principal,
  amount,
  fromSubAccount,
}: Omit<PendingSessionStake, 'createdAt'>): { memo: bigint; createdAt: bigint } | undefined => {
  const found = Object.entries(readAllPendingSessionStakes()).find(
    ([, pending]) =>
      pending.principal === principal &&
      pending.fromSubAccount === fromSubAccount &&
      Number(pending.amount) === Number(amount),
  );

  return found && { memo: BigInt(found[0]), createdAt: BigInt(found[1].createdAt) };
};
