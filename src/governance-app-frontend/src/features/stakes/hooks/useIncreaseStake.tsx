import { AccountIdentifier, TransferError } from '@icp-sdk/canisters/ledger/icp';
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
import { isCertifiedRejectError } from '@utils/errors';
import { duplicateTransferOf } from '@utils/errors/duplicateTransfer';
import { isTopUpInStakeError } from '@utils/errors/governance';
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
   * The saved record of this Ledger top-up, read before any wait in the form. A recovery pass can
   * clear the record during that wait; the copy keeps a retry from sending a second transfer.
   */
  pendingTopUp?: PendingDeviceTopUp;
};

// The device top-ups are keyed by their parameters, so the same top-up sent again from any
// view or session is the same ledger transaction, not a second one.
export const deviceTopUpKey = ({
  signer,
  accountIdentifier,
  amount,
}: Pick<IncreaseStakeParams, 'signer' | 'accountIdentifier' | 'amount'>) =>
  [
    signer?.kind === 'ledger' ? signer.principal : '',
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
 */
export function useIncreaseStake() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { identity } = useInternetIdentity();
  const { canister: governanceCanister, authenticated: isGovernanceAuthenticated } =
    useNnsGovernance();
  const { canister: ledgerCanister } = useIcpLedger();

  // Keep the createdAt value for retry purposes (used for deduplication at the ledger level)
  const createdAtRef = useRef<bigint | null>(null);

  return useMutation({
    mutationFn: async (params: IncreaseStakeParams) => {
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
      const amountE8s = bigIntMul(E8Sn, params.amount);
      const to = AccountIdentifier.fromHex(params.accountIdentifier);

      // Use stored createdAt for retry deduplication, or generate a new one
      const key = deviceTopUpKey(params);
      const captured = params.pendingTopUp;
      const latest = signer.kind === 'ledger' ? readPendingDeviceTopUp(key) : undefined;
      // A record with another createdAt is another transfer, for example from another tab.
      const stored = captured && latest?.createdAt !== captured.createdAt ? undefined : latest;
      // The form read an unconfirmed record that is gone now: its transfer may have landed and
      // been staked. Stop; a new submit is the user's choice to send a new transfer.
      if (signer.kind === 'ledger' && !stored && captured?.transferred === false) {
        throw new Error(t(($) => $.neuronDetailModal.increaseStake.errors.earlierTransferUnknown));
      }
      const record = stored ?? captured;
      const createdAt =
        (record ? BigInt(record.createdAt) : createdAtRef.current) ?? nowInBigIntNanoSeconds();
      if (signer.kind !== 'ledger') createdAtRef.current = createdAt;

      if (signer.kind === 'ledger') {
        const pending = {
          neuronId: params.neuronId.toString(),
          amount: params.amount.toString(),
          createdAt: createdAt.toString(),
        };
        // Step 1: the device signs the transfer to the neuron's account identifier. A top-up
        // whose transfer went through retries the refresh only, from any view or session.
        if (!record?.transferred) {
          // Written before the signature: the device can sign after a cancelled dialog.
          writePendingDeviceTopUp(key, { ...pending, transferred: false });
          await runApprovedDeviceCall(
            signer.principal,
            async (signal) => {
              const deviceLedger = await getIcpLedgerCanister({ signer });
              // A cancel during the device connection must not ask for a signature.
              if (signal.aborted) throw new DeviceActionCancelledError();
              try {
                await deviceLedger.transfer({
                  to,
                  amount: amountE8s,
                  fee: ICP_TRANSACTION_FEE_E8Sn,
                  createdAt,
                });
              } catch (error: unknown) {
                // The device signed an earlier attempt after its dialog was cancelled. The ICP
                // is on the neuron account, so the refresh below picks it up.
                if (duplicateTransferOf(error) === undefined) throw error;
              }
              // Confirmed here, not after the dialog: a cancelled dialog does not stop the
              // device, and the recovery pass must refresh a transfer that landed late.
              writePendingDeviceTopUp(key, { ...pending, transferred: true });
            },
            {
              description: t(($) => $.neuronDetailModal.increaseStake.ledgerDevice.approveTransfer),
              detail: (
                <span className="flex flex-col gap-1">
                  <span>{t(($) => $.common.inIcp, { value: params.amount })}</span>
                  <span>{params.accountIdentifier}</span>
                </span>
              ),
            },
          ).catch((error: unknown) => {
            // The ledger rejected this transfer: the next attempt is a new transaction. A
            // cancelled approval keeps its createdAt, the device can still sign it.
            if (
              (error instanceof Error && isCertifiedRejectError(error)) ||
              error instanceof TransferError
            ) {
              clearPendingDeviceTopUp(key, pending.createdAt);
            }
            throw error;
          });
        }

        // Step 2: the device cannot sign `claim_or_refresh`. Anyone can refresh a neuron by id,
        // but only the controller can add less than the minimum stake. A recovery pass may
        // refresh this top-up at the same time: wait for it, and skip a top-up that it added.
        await waitForRecoveryPass();
        if (readPendingDeviceTopUp(key) !== undefined) {
          const refreshGovernance = params.sessionIsController
            ? governanceCanister
            : await getAnonymousNnsGovernanceCanister();
          await refresh(refreshGovernance);
          clearPendingDeviceTopUp(key, pending.createdAt);
        }
      } else {
        // Step 1: Transfer ICP to the neuron's account identifier
        try {
          await ledgerCanister.transfer({
            to,
            amount: amountE8s,
            fee: ICP_TRANSACTION_FEE_E8Sn,
            fromSubAccount: params.fromSubAccount,
            createdAt,
          });
        } catch (error: unknown) {
          // An earlier attempt landed and its refresh failed. The ICP is on the neuron account,
          // so the refresh below picks it up.
          if (duplicateTransferOf(error) === undefined) throw error;
        }

        // Step 2: Refresh the neuron to update the cached stake
        await refresh(governanceCanister);
      }

      // Reset createdAt only after the full flow succeeds
      createdAtRef.current = null;

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.ICP_LEDGER.ACCOUNT_BALANCE, params.selectedAccountId],
        }),
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS] }),
      ]).catch(failedRefresh);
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
