import { IcrcError, InsufficientFundsError, TxTooOldError } from '@icp-sdk/canisters/ledger/icp';
import { IcrcTransferError } from '@icp-sdk/canisters/ledger/icrc';

import { isDeviceActionCancelled } from '@hooks/useDeviceAction';
import { isLedgerDeviceError } from '@common/ledger/errors';

import { isCertifiedRejectError } from './certified';

/** What a failed transfer call says about the payment, the earlier attempts included. */
export enum TransferOutcome {
  /** This attempt did not reach the ledger. The device can still sign an earlier one. */
  NotSent = 'notSent',
  /** No attempt of this payment went through. The next attempt can be a new transaction. */
  Rejected = 'rejected',
  /** The payment may have gone through. The next attempt must be the same transaction. */
  Unknown = 'unknown',
  /** An earlier attempt may have gone through, and the ledger cannot detect a duplicate any more. */
  Expired = 'expired',
}

/** The message tells the user what happened to the ICP. `cause` is the error of the call. */
export class TransferOutcomeError extends Error {
  constructor(message: string, cause: unknown) {
    super(message, { cause });
    this.name = 'TransferOutcomeError';
  }
}

const hasIcrcErrorType = (error: unknown, type: string): boolean =>
  error instanceof IcrcTransferError &&
  typeof error.errorType === 'object' &&
  error.errorType !== null &&
  type in error.errorType;

/**
 * Handle a duplicate before this call: it is a done payment, see `duplicateTransferOf`.
 *
 * A rejection of a retry says nothing about the earlier attempt, with one exception: the ledger
 * checks the balance after the duplicates, so "insufficient funds" means that there is none.
 */
export const getTransferOutcome = (error: unknown, isRetry: boolean): TransferOutcome => {
  if (isDeviceActionCancelled(error) || isLedgerDeviceError(error)) return TransferOutcome.NotSent;

  const isRejection =
    error instanceof IcrcError ||
    error instanceof IcrcTransferError ||
    (error instanceof Error && isCertifiedRejectError(error));
  if (!isRejection) return TransferOutcome.Unknown;
  if (!isRetry) return TransferOutcome.Rejected;

  if (error instanceof InsufficientFundsError || hasIcrcErrorType(error, 'InsufficientFunds')) {
    return TransferOutcome.Rejected;
  }
  if (error instanceof TxTooOldError || hasIcrcErrorType(error, 'TooOld')) {
    return TransferOutcome.Expired;
  }

  return TransferOutcome.Unknown;
};
