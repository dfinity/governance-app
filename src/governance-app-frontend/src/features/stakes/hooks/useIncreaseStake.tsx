import { AccountIdentifier, type IcpLedgerCanister } from '@icp-sdk/canisters/ledger/icp';
import { nowInBigIntNanoSeconds } from '@dfinity/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { getAmountRange, getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';

import { E8Sn, ICP_TRANSACTION_FEE_E8Sn } from '@constants/extra';
import { useNnsGovernance } from '@hooks/governance';
import { useIcpLedger } from '@hooks/icpLedger';
import { DeviceActionCancelledError } from '@hooks/useDeviceAction';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { bigIntMul } from '@utils/bigInt';
import { duplicateTransferOf } from '@utils/errors/duplicateTransfer';
import { isRefreshBelowMinimumError, isTopUpInStakeError } from '@utils/errors/governance';
import {
  getTransferOutcome,
  TransferOutcome,
  TransferOutcomeError,
} from '@utils/errors/transferOutcome';
import { failedRefresh, QUERY_KEYS } from '@utils/query';
import { getAnonymousNnsGovernanceCanister, getIcpLedgerCanister } from '@common/canisters';
import { runApprovedDeviceCall } from '@common/ledger/approvedDeviceCall';
import { II_SIGNER, type Signer } from '@common/ledger/signer';

import {
  clearPendingDeviceTopUp,
  type PendingDeviceTopUp,
  readPendingDeviceTopUp,
  writePendingDeviceTopUp,
} from '../utils/pendingDeviceTopUp';
import { waitForRecoveryPass } from './useClaimPendingDeviceStakes';

type IncreaseStakeParams = {
  neuronId: bigint;
  accountIdentifier: string;
  amount: number;
  fromSubAccount?: number[];
  selectedAccountId: string;
  /** Who signs the transfer. The source account decides. Defaults to the Internet Identity session. */
  signer?: Signer;
  /**
   * True if the Internet Identity principal controls the neuron. Governance adds an increase
   * below the minimum stake (1 ICP) only on a refresh by the controller.
   */
  sessionIsController?: boolean;
  /**
   * The saved record of this top-up, read before any wait in the form. A recovery pass can
   * clear the record during that wait; the copy keeps a retry from sending a second transfer.
   */
  pendingTopUp?: PendingDeviceTopUp;
};

type IncreaseStakeResult = {
  /** True if an earlier attempt already made the transfer, so this one sent nothing. */
  alreadySent: boolean;
};

// The top-ups are keyed by their parameters, so the same top-up sent again from any view or
// session is the same ledger transaction, not a second one.
export const topUpKey = ({
  sender,
  fromSubAccount,
  accountIdentifier,
  amount,
}: Pick<IncreaseStakeParams, 'fromSubAccount' | 'accountIdentifier' | 'amount'> & {
  /** The principal that signs the transfer. */
  sender: string;
}) =>
  [
    fromSubAccount ? `${sender}.${fromSubAccount.join(',')}` : sender,
    accountIdentifier,
    bigIntMul(E8Sn, amount).toString(),
  ].join('|');

/**
 * Hook to increase stake on an existing neuron.
 * Following the nns-dapp pattern:
 * 1. Transfer ICP to the neuron's account identifier.
 * 2. Call claimOrRefreshNeuron to update the cached stake.
 *
 * A Ledger device account signs the transfer on the device, behind the approval dialog. The
 * device cannot sign `claim_or_refresh`. So the session refreshes a neuron that it controls, and
 * the anonymous governance canister refreshes any other neuron. The target neuron can belong to
 * the session or to a device.
 *
 * The transfer is saved before the call, so a retry after a lost reply is the same ledger
 * transaction, also after the view closes or the page reloads. Once the transfer went through, a
 * retry refreshes the neuron only.
 */
export function useIncreaseStake() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { identity } = useInternetIdentity();
  const { canister: governanceCanister, authenticated: isGovernanceAuthenticated } =
    useNnsGovernance();
  const { canister: ledgerCanister } = useIcpLedger();

  // The unsettled session top-up of this view. A retry uses its `createdAt` even when another tab
  // finished the top-up and cleared the saved record.
  const attemptRef = useRef<{ key: string; createdAt: bigint } | null>(null);

  return useMutation({
    mutationFn: async (params: IncreaseStakeParams): Promise<IncreaseStakeResult> => {
      if (!governanceCanister || !ledgerCanister || !identity) {
        throw new Error(t(($) => $.neuronDetailModal.increaseStake.errors.failed));
      }
      // While the session agent is rebuilt, the client is anonymous and cannot add less than the
      // minimum stake. Stop before the transfer.
      if (params.sessionIsController && !isGovernanceAuthenticated) {
        throw new Error(t(($) => $.neuronDetailModal.increaseStake.errors.failed));
      }

      // A refused refresh after a landed transfer of at least the minimum stake is a refresh
      // that another call already did.
      const refresh = async (canister: typeof governanceCanister) => {
        try {
          await canister.claimOrRefreshNeuron({
            neuronId: params.neuronId,
            by: { NeuronIdOrSubaccount: {} },
          });
        } catch (error: unknown) {
          if (!isTopUpInStakeError(error, amountE8s)) throw error;
        }
      };

      const signer = params.signer ?? II_SIGNER;
      const getRefreshCanister = async () =>
        signer.kind !== 'ledger' || params.sessionIsController
          ? governanceCanister
          : getAnonymousNnsGovernanceCanister();
      const amountE8s = bigIntMul(E8Sn, params.amount);
      const to = AccountIdentifier.fromHex(params.accountIdentifier);

      const sender = signer.kind === 'ledger' ? signer.principal : identity.getPrincipal().toText();
      const key = topUpKey({ ...params, sender });
      const captured = params.pendingTopUp;
      const latest = readPendingDeviceTopUp(key);
      // A record with another createdAt is another transfer, for example from another tab.
      const stored = captured && latest?.createdAt !== captured.createdAt ? undefined : latest;
      // The form read an unconfirmed record that is gone now: its transfer may have landed and
      // been staked. Stop; a new submit is the user's choice to send a new transfer.
      if (!stored && captured?.transferred === false) {
        throw new Error(t(($) => $.neuronDetailModal.increaseStake.errors.earlierTransferUnknown));
      }
      const record = stored ?? captured;
      const earlier = record
        ? BigInt(record.createdAt)
        : attemptRef.current?.key === key
          ? attemptRef.current.createdAt
          : undefined;
      const createdAt = earlier ?? nowInBigIntNanoSeconds();
      if (signer.kind !== 'ledger') attemptRef.current = { key, createdAt };

      const pending: Omit<PendingDeviceTopUp, 'transferred'> = {
        neuronId: params.neuronId.toString(),
        amount: params.amount.toString(),
        createdAt: createdAt.toString(),
        ...(signer.kind === 'ledger' ? {} : { sessionPrincipal: sender }),
      };

      let alreadySent = record?.transferred ?? false;
      const transfer = async (canister: IcpLedgerCanister) => {
        try {
          await canister.transfer({
            to,
            amount: amountE8s,
            fee: ICP_TRANSACTION_FEE_E8Sn,
            fromSubAccount: params.fromSubAccount,
            createdAt,
          });
        } catch (error: unknown) {
          // An earlier attempt landed: its reply was lost, or the device signed it after its
          // dialog was cancelled. The ICP is on the neuron account, so the refresh picks it up.
          if (duplicateTransferOf(error) === undefined) throw error;
          alreadySent = true;
        }
        // Confirmed here, not after the dialog: a cancelled dialog does not stop the device, and
        // the recovery pass must refresh a transfer that landed late.
        // A late reply must not replace the record of a newer transfer.
        const current = readPendingDeviceTopUp(key);
        if (current === undefined || current.createdAt === pending.createdAt) {
          writePendingDeviceTopUp(key, { ...pending, transferred: true });
        }
      };

      // Step 1: transfer to the account identifier of the neuron. A top-up whose transfer went
      // through retries the refresh only, from any view or session.
      if (!record?.transferred) {
        // Written before the call: a lost reply or a cancelled dialog can hide a done transfer.
        writePendingDeviceTopUp(key, { ...pending, transferred: false });
        try {
          if (signer.kind === 'ledger') {
            await runApprovedDeviceCall(
              signer.principal,
              async (signal) => {
                const deviceLedger = await getIcpLedgerCanister({ signer });
                // A cancel during the device connection must not ask for a signature.
                if (signal.aborted) throw new DeviceActionCancelledError();
                await transfer(deviceLedger);
              },
              {
                description: t(
                  ($) => $.neuronDetailModal.increaseStake.ledgerDevice.approveTransfer,
                ),
                detail: (
                  <span className="flex flex-col gap-1">
                    <span>{t(($) => $.common.inIcp, { value: params.amount })}</span>
                    <span>{params.accountIdentifier}</span>
                  </span>
                ),
              },
            );
          } else {
            await transfer(ledgerCanister);
          }
        } catch (error: unknown) {
          const outcome = getTransferOutcome(error, earlier !== undefined);
          // The earlier attempt can have landed with no refresh since, and then the stake does not
          // show it. Refresh first. If that fails, the record stays for the next attempt or pass.
          let isRefreshed = true;
          if (outcome === TransferOutcome.Expired) {
            try {
              await refresh(await getRefreshCanister());
            } catch (refreshError: unknown) {
              isRefreshed = isRefreshBelowMinimumError(refreshError);
            }
            await queryClient
              .invalidateQueries({ queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS] })
              .catch(failedRefresh);
          }
          if (
            outcome === TransferOutcome.Rejected ||
            (outcome === TransferOutcome.Expired && isRefreshed)
          ) {
            // The next attempt is a new transaction.
            clearPendingDeviceTopUp(key, pending.createdAt);
            attemptRef.current = null;
          }
          if (outcome === TransferOutcome.Expired) {
            throw new TransferOutcomeError(
              t(($) => $.neuronDetailModal.increaseStake.errors.earlierTransferUnknown),
              error,
            );
          }
          if (outcome === TransferOutcome.Unknown) {
            throw new TransferOutcomeError(
              t(($) => $.errors.transferUnconfirmed),
              error,
            );
          }
          throw error;
        }
      }

      // Step 2: refresh the neuron. The device cannot sign `claim_or_refresh`. Anyone can refresh a
      // neuron by id, but only the controller can add less than the minimum stake. A recovery pass
      // may refresh this top-up at the same time: wait for it, and skip a top-up that it added.
      try {
        await waitForRecoveryPass();
        if (readPendingDeviceTopUp(key) !== undefined) {
          await refresh(await getRefreshCanister());
          clearPendingDeviceTopUp(key, pending.createdAt);
        }
      } catch (error: unknown) {
        throw new TransferOutcomeError(
          t(($) => $.neuronDetailModal.increaseStake.errors.transferDone),
          error,
        );
      }

      // Reset only after the full flow succeeds.
      attemptRef.current = null;

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.ICP_LEDGER.ACCOUNT_BALANCE, params.selectedAccountId],
        }),
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS] }),
      ]).catch(failedRefresh);

      return { alreadySent };
    },
    onSuccess: (_, params) => {
      const properties = { amount_range: getAmountRange(params.amount) };
      analytics.event(AnalyticsEvent.NeuronIncreaseStake, properties);
      if (params.signer?.kind === 'ledger') {
        analytics.event(AnalyticsEvent.LedgerDeviceTopUp, properties);
      }
    },
    onError: (error, params) => {
      const properties = { reason: getErrorReason(error) };
      analytics.event(AnalyticsEvent.NeuronIncreaseStakeError, properties);
      if (params.signer?.kind === 'ledger') {
        analytics.event(AnalyticsEvent.LedgerDeviceTopUpError, properties);
      }
    },
  });
}
