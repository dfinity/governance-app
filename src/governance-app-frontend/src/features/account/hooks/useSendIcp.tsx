import { AccountIdentifier, type IcpLedgerCanister } from '@icp-sdk/canisters/ledger/icp';
import { decodeIcrcAccount, encodeIcrcAccount } from '@icp-sdk/canisters/ledger/icrc';
import { nowInBigIntNanoSeconds, toNullable } from '@dfinity/utils';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  clearPendingSend,
  readPendingSend,
  toPendingSendKey,
  writePendingSend,
} from '@features/account/utils/pendingSend';
import { encodeMemoToIcp, encodeMemoToIcrc1 } from '@features/account/utils/transactionMemo';
import { AnalyticsEvent } from '@features/analytics/events';
import { getAmountRange, getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';

import { E8Sn } from '@constants/extra';
import { useIcpLedger } from '@hooks/icpLedger/useIcpLedger';
import { DeviceActionCancelledError } from '@hooks/useDeviceAction';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { isValidIcpAddress } from '@utils/address';
import { bigIntMul } from '@utils/bigInt';
import { duplicateTransferOf } from '@utils/errors/duplicateTransfer';
import {
  getTransferOutcome,
  TransferOutcome,
  TransferOutcomeError,
} from '@utils/errors/transferOutcome';
import { getIcpLedgerCanister } from '@common/canisters';
import { runApprovedDeviceCall } from '@common/ledger/approvedDeviceCall';
import { II_SIGNER, type Signer } from '@common/ledger/signer';

export type SendIcpParams = {
  /** An ICP account identifier or an ICRC-1 account. */
  toAccount: string;
  /** The amount in ICP, as typed. */
  amount: string;
  fromSubAccount?: Uint8Array | number[];
  /** The transaction memo, when the feature is on and the user typed one. */
  memo?: string;
  /** Who signs the transfer. The source account decides. Defaults to the Internet Identity session. */
  signer?: Signer;
  /** The entry point and the address book use, for the analytics events. */
  analytics: { variant: string; address_book: 'yes' | 'no' };
};

// The key holds the values the ledger sees, so "1" and "1.0", the memos "7" and "007", an
// absent ICP memo and "0", or a hex account in two cases are one payment.
const pendingSendKey = (
  { toAccount, amount, fromSubAccount, memo }: SendIcpParams,
  sender: string,
) => {
  const isIcp = isValidIcpAddress(toAccount);

  return toPendingSendKey([
    sender,
    fromSubAccount?.join(',') ?? '',
    isIcp ? toAccount.toLowerCase() : encodeIcrcAccount(decodeIcrcAccount(toAccount)),
    bigIntMul(E8Sn, Number(amount)).toString(),
    isIcp ? encodeMemoToIcp(memo ?? '0').toString() : (memo ?? ''),
  ]);
};

type SendIcpResult = {
  blockIndex: bigint;
  /** True if an earlier attempt already made this payment, so this one sent nothing. */
  alreadySent: boolean;
};

/**
 * Sends ICP to an ICP or ICRC-1 account.
 *
 * The `createdAt` of an attempt is saved before the call and kept until the outcome is known, also
 * after a dialog reset or a page reload. A lost reply or a late device signature can hide a done
 * payment, so the same payment sent again is the same ledger transaction, and the ledger answers
 * with a duplicate instead of a second transfer. A Ledger device account signs on the device,
 * behind the approval dialog that shows the amount and the destination.
 */
export function useSendIcp() {
  const { t } = useTranslation();
  const { canister: ledgerCanister } = useIcpLedger();
  const { identity } = useInternetIdentity();

  // The unsettled attempt of this dialog. A retry uses its `createdAt` even when another tab
  // finished the payment and cleared the saved record.
  const attemptRef = useRef<{ key: string; createdAt: bigint } | null>(null);
  const resetCreatedAt = () => {
    attemptRef.current = null;
  };

  const sendProperties = ({ toAccount, analytics: properties }: SendIcpParams) => ({
    ...properties,
    destination: isValidIcpAddress(toAccount) ? 'icp' : 'icrc1',
  });

  const mutation = useMutation({
    mutationFn: async (params: SendIcpParams): Promise<SendIcpResult> => {
      const { toAccount, amount, fromSubAccount, memo, signer = II_SIGNER } = params;
      const sender =
        signer.kind === 'ledger' ? signer.principal : identity?.getPrincipal().toText();
      if (!sender || !ledgerCanister) throw new Error(t(($) => $.common.unknownError));

      const transferAmount = bigIntMul(E8Sn, Number(amount));
      const subAccountArr = fromSubAccount ? Array.from(fromSubAccount) : undefined;
      const key = pendingSendKey(params, sender);
      const saved = readPendingSend(key);
      const earlier = attemptRef.current?.key === key ? attemptRef.current.createdAt : saved;
      const isRetry = earlier !== undefined;
      const attempt = { key, createdAt: earlier ?? nowInBigIntNanoSeconds() };
      const { createdAt } = attempt;

      const transfer = (canister: IcpLedgerCanister) => {
        if (isValidIcpAddress(toAccount)) {
          return canister.transfer({
            to: AccountIdentifier.fromHex(toAccount),
            amount: transferAmount,
            fromSubAccount: subAccountArr,
            memo: memo !== undefined ? encodeMemoToIcp(memo) : undefined,
            createdAt,
          });
        }

        const { owner, subaccount } = decodeIcrcAccount(toAccount);
        return canister.icrc1Transfer({
          to: { owner, subaccount: toNullable(subaccount) },
          fromSubAccount: subAccountArr ? Uint8Array.from(subAccountArr) : undefined,
          amount: transferAmount,
          icrc1Memo: memo !== undefined ? encodeMemoToIcrc1(memo) : undefined,
          createdAt,
        });
      };

      const send = async (canister: IcpLedgerCanister): Promise<SendIcpResult> => {
        try {
          return { blockIndex: await transfer(canister), alreadySent: false };
        } catch (error: unknown) {
          // The ledger holds the transfer of an earlier attempt, so this payment is done.
          const duplicateOf = duplicateTransferOf(error);
          if (duplicateOf === undefined) throw error;
          return { blockIndex: duplicateOf, alreadySent: true };
        }
      };

      const settle = () => {
        clearPendingSend(key, createdAt);
        if (attemptRef.current === attempt) attemptRef.current = null;
      };

      // A saved record with another `createdAt` is a newer payment, from another tab. Keep it.
      if (saved === undefined) writePendingSend(key, createdAt);
      attemptRef.current = attempt;

      try {
        const result =
          signer.kind === 'ledger'
            ? await runApprovedDeviceCall(
                signer.principal,
                async (signal) => {
                  const deviceLedger = await getIcpLedgerCanister({ signer });
                  // A cancel during the device connection must not ask for a signature.
                  if (signal.aborted) throw new DeviceActionCancelledError();
                  return send(deviceLedger);
                },
                {
                  description: t(($) => $.account.ledgerDevice.approveTransfer),
                  detail: (
                    <span className="flex flex-col gap-1">
                      <span>{t(($) => $.common.inIcp, { value: amount })}</span>
                      <span>{toAccount}</span>
                    </span>
                  ),
                },
              )
            : await send(ledgerCanister);
        settle();
        return result;
      } catch (error: unknown) {
        switch (getTransferOutcome(error, isRetry)) {
          case TransferOutcome.NotSent:
            throw error;
          case TransferOutcome.Rejected:
            settle();
            throw error;
          case TransferOutcome.Expired:
            settle();
            throw new TransferOutcomeError(
              t(($) => $.account.earlierTransferUnknown),
              error,
            );
          case TransferOutcome.Unknown:
            throw new TransferOutcomeError(
              t(($) => $.errors.transferUnconfirmed),
              error,
            );
        }
      }
    },
    onSuccess: (_, params) => {
      const properties = {
        ...sendProperties(params),
        amount_range: getAmountRange(Number(params.amount)),
      };
      analytics.event(AnalyticsEvent.AccountSendIcp, properties);
      if (params.signer?.kind === 'ledger') {
        analytics.event(AnalyticsEvent.LedgerDeviceSend, properties);
      }
    },
    onError: (error, params) => {
      const properties = { ...sendProperties(params), reason: getErrorReason(error) };
      analytics.event(AnalyticsEvent.AccountSendIcpError, properties);
      if (params.signer?.kind === 'ledger') {
        analytics.event(AnalyticsEvent.LedgerDeviceSendError, properties);
      }
    },
  });

  return { ...mutation, resetCreatedAt };
}
