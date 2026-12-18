import { IcpIndexDid } from '@icp-sdk/canisters/ledger/icp';

import { TransactionType } from '@features/account/types';

export const getAmountE8s = (operation: IcpIndexDid.Operation): bigint | null => {
  if ('Transfer' in operation) return operation.Transfer.amount.e8s;
  if ('Mint' in operation) return operation.Mint.amount.e8s;
  if ('Burn' in operation) return operation.Burn.amount.e8s;
  if ('Approve' in operation) return operation.Approve.allowance.e8s;
  return null;
};

export const detectTransactionType = (
  operation: IcpIndexDid.Operation,
  accountId: string,
  neuronAccountIds: Set<string>,
): TransactionType => {
  if ('Mint' in operation) return TransactionType.MINT;
  if ('Burn' in operation) return TransactionType.BURN;
  if ('Approve' in operation) return TransactionType.APPROVE;
  if (!('Transfer' in operation)) return TransactionType.UNKNOWN;

  const transfer = operation.Transfer;

  if (neuronAccountIds.has(transfer.to) && transfer.from === accountId)
    return TransactionType.STAKE;
  if (transfer.from === accountId && transfer.to === accountId) return TransactionType.SELF;
  if (transfer.from === accountId) return TransactionType.SEND;
  if (transfer.to === accountId) return TransactionType.RECEIVE;

  return TransactionType.UNKNOWN;
};

/**
 * The other side of a transfer: the sender of a receive, the recipient of a send or a stake.
 * Null for a mint, a burn, an approval, and a self transfer.
 */
export const getCounterparty = (
  operation: IcpIndexDid.Operation,
  type: TransactionType,
): string | null => {
  if (!('Transfer' in operation)) return null;
  if (type === TransactionType.RECEIVE) return operation.Transfer.from;
  if (type === TransactionType.SEND || type === TransactionType.STAKE) return operation.Transfer.to;
  return null;
};
