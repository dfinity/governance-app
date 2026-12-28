import type { NnsGovernanceCanister } from '@icp-sdk/canisters/nns';
import { Principal } from '@icp-sdk/core/principal';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { E8Sn } from '@constants/extra';
import { useNnsGovernance } from '@hooks/governance';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { bigIntMul } from '@utils/bigInt';
import { isRefreshBelowMinimumError, isTopUpInStakeError } from '@utils/errors/governance';
import { successNotification } from '@utils/notification';
import { isTransferExpired } from '@utils/pendingRecords';
import { failedRefresh, QUERY_KEYS } from '@utils/query';
import { getAnonymousNnsGovernanceCanister } from '@common/canisters';
import { runOnDevice } from '@common/ledger/deviceQueue';

import { claimDeviceStake } from '../utils/claimDeviceStake';
import {
  clearPendingDeviceStake,
  type PendingDeviceStake,
  readAllPendingDeviceStakes,
} from '../utils/pendingDeviceStake';
import {
  clearPendingDeviceTopUp,
  type PendingDeviceTopUp,
  readAllPendingDeviceTopUps,
  readPendingDeviceTopUp,
  writePendingDeviceTopUp,
} from '../utils/pendingDeviceTopUp';
import {
  clearPendingSessionStake,
  type PendingSessionStake,
  readAllPendingSessionStakes,
} from '../utils/pendingSessionStake';

/** The signed-in session. Its principal owns the records of its own transfers. */
type Session = { governance: NnsGovernanceCanister; principal: string };

export type RecoveredDeviceStakes = {
  /** The stakes claimed in this pass. The neuron has no hotkey yet. */
  claimed: Array<{ principal: string; pending: PendingDeviceStake; neuronId: bigint }>;
  /** The stakes of the session claimed in this pass. */
  claimedBySession: PendingSessionStake[];
  /** The confirmed top-ups refreshed in this pass. */
  refreshed: PendingDeviceTopUp[];
  /** True if any refresh in this pass worked, an unconfirmed top-up included. */
  anyRefreshed: boolean;
};

// One pass at a time, shared by every mount.
let pass: { promise: Promise<RecoveredDeviceStakes>; principal?: string } | undefined;

/**
 * Claims the stake transfers that a Ledger device signed and that no wizard claimed yet, and
 * refreshes the neurons of the top-up transfers that no view refreshed yet.
 *
 * The claim is anonymous and the refresh uses the session when it is signed in, so neither needs
 * the device or a balance. A claim waits in the
 * queue of its device, so a cancelled transfer that the device still signs lands before the
 * claim reads the sub-account. A stake record whose sub-account holds no ICP is forgotten. A
 * failed call keeps its record for the next pass.
 *
 * The stake and top-up transfers of the session leave records too, in case a reply was lost. The
 * pass handles only the records of the principal that is signed in.
 */
const runPass = async (session?: Session): Promise<RecoveredDeviceStakes> => {
  const result: RecoveredDeviceStakes = {
    claimed: [],
    claimedBySession: [],
    refreshed: [],
    anyRefreshed: false,
  };

  for (const [principal, pending] of Object.entries(readAllPendingDeviceStakes())) {
    try {
      const neuronId = await runOnDevice(principal, () =>
        claimDeviceStake({
          controller: Principal.fromText(principal),
          memo: BigInt(pending.memo),
        }),
      );
      clearPendingDeviceStake(principal, pending.memo);
      if (neuronId !== undefined) result.claimed.push({ principal, pending, neuronId });
    } catch (error: unknown) {
      console.warn('Failed to claim a pending Ledger device stake.', error);
    }
  }

  for (const [memo, pending] of Object.entries(readAllPendingSessionStakes())) {
    if (session?.principal !== pending.principal) continue;
    // Read before the claim: a transfer can still land while a claim that starts earlier runs.
    const isExpired = isTransferExpired(BigInt(pending.createdAt));
    try {
      const neuronId = await claimDeviceStake({
        controller: Principal.fromText(pending.principal),
        memo: BigInt(memo),
        canister: session.governance,
      });
      if (neuronId !== undefined) result.claimedBySession.push(pending);
      // An empty sub-account is no final answer: the transfer can still be on its way.
      if (neuronId !== undefined || isExpired) {
        clearPendingSessionStake(memo);
      }
    } catch (error: unknown) {
      console.warn('Failed to claim a pending stake.', error);
    }
  }

  for (const [key, pending] of Object.entries(readAllPendingDeviceTopUps())) {
    if (pending.sessionPrincipal && pending.sessionPrincipal !== session?.principal) continue;
    if (pending.refreshedAfterExpiry) continue;
    // Read before the refresh, for the same reason as for a stake.
    const isExpired = isTransferExpired(BigInt(pending.createdAt));
    try {
      // An unconfirmed transfer may have reached the ledger right before a reload, so its
      // neuron is refreshed too. The session refreshes as the controller of its own neurons,
      // which adds any amount.
      const governance = session?.governance ?? (await getAnonymousNnsGovernanceCanister());
      let refreshWorked = true;
      try {
        await governance.claimOrRefreshNeuron({
          neuronId: BigInt(pending.neuronId),
          by: { NeuronIdOrSubaccount: {} },
        });
      } catch (error: unknown) {
        // The neuron account holds less than the minimum stake above the stake: nothing
        // landed, an amount that only the controller can add, or a transfer that another
        // refresh already added.
        if (!isRefreshBelowMinimumError(error)) throw error;
        if (pending.transferred) {
          if (isTopUpInStakeError(error, bigIntMul(E8Sn, Number(pending.amount)))) {
            clearPendingDeviceTopUp(key, pending.createdAt);
          }
          continue;
        }
        // An anonymous refusal cannot rule out a landed transfer that the controller can still
        // add, so the record waits for a signed-in pass.
        if (session === undefined) continue;
        refreshWorked = false;
      }
      if (refreshWorked) result.anyRefreshed = true;
      if (pending.transferred) {
        clearPendingDeviceTopUp(key, pending.createdAt);
        result.refreshed.push(pending);
        continue;
      }
      // Unconfirmed: nothing tells if this transfer landed. The record stays, so the same top-up
      // sent again gets the "too old" answer of the ledger, and the user a warning, first.
      if (isExpired && readPendingDeviceTopUp(key)?.createdAt === pending.createdAt) {
        writePendingDeviceTopUp(key, { ...pending, refreshedAfterExpiry: true });
      }
    } catch (error: unknown) {
      console.warn('Failed to refresh a pending top-up.', error);
    }
  }

  return result;
};

/** Resolves when the recovery pass that runs, if any, ends. */
export const waitForRecoveryPass = async (): Promise<void> => {
  await pass?.promise.catch(() => undefined);
};

/**
 * Runs one recovery pass, or joins the pass that runs. A call with the session after an anonymous
 * pass runs a second pass when the first ends, so the controller refreshes too. The results of
 * both passes come back together.
 */
export const claimPendingDeviceStakes = (session?: Session): Promise<RecoveredDeviceStakes> => {
  if (pass && (session === undefined || pass.principal === session.principal)) return pass.promise;

  // The results of a pass that another principal started belong to that principal.
  const isOtherSession = pass?.principal !== undefined;
  const previous = pass?.promise;
  const promise = (async () => {
    const first = await previous;
    const second = await runPass(session);
    if (first === undefined || isOtherSession) return second;
    return {
      claimed: [...first.claimed, ...second.claimed],
      claimedBySession: [...first.claimedBySession, ...second.claimedBySession],
      refreshed: [...first.refreshed, ...second.refreshed],
      anyRefreshed: first.anyRefreshed || second.anyRefreshed,
    };
  })().finally(() => {
    if (pass?.promise === promise) pass = undefined;
  });
  pass = { promise, principal: session?.principal };
  return promise;
};

/**
 * Runs one recovery pass on mount and each time `enabled` turns true. A claimed neuron gets a
 * toast: it has no hotkey yet, so the user adds one from the device account. A refreshed
 * top-up gets a toast too.
 */
export const useClaimPendingDeviceStakes = (enabled = true): void => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canister, authenticated } = useNnsGovernance();
  const principal = useInternetIdentity().identity?.getPrincipal().toText();
  const sessionGovernance = authenticated ? canister : undefined;

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const session =
      sessionGovernance && principal ? { governance: sessionGovernance, principal } : undefined;

    void claimPendingDeviceStakes(session).then(
      ({ claimed, claimedBySession, refreshed, anyRefreshed }) => {
        if (!active) return;
        if (claimed.length === 0 && claimedBySession.length === 0 && !anyRefreshed) return;
        claimedBySession.forEach((pending) =>
          successNotification({
            title: t(($) => $.stakeWizardModal.recoveredTitle),
            description: t(($) => $.stakeWizardModal.recovered, { amount: pending.amount }),
          }),
        );
        claimed.forEach(({ pending }) =>
          successNotification({
            title: t(($) => $.stakeWizardModal.ledgerDevice.recoveredTitle),
            description: t(($) => $.stakeWizardModal.ledgerDevice.recovered, {
              amount: pending.amount,
            }),
          }),
        );
        refreshed.forEach((pending) =>
          successNotification({
            title: t(($) => $.neuronDetailModal.increaseStake.ledgerDevice.recoveredTitle),
            description: t(($) => $.neuronDetailModal.increaseStake.ledgerDevice.recovered, {
              amount: pending.amount,
            }),
          }),
        );
        queryClient
          .invalidateQueries({ queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS] })
          .catch(failedRefresh);
      },
    );

    return () => {
      active = false;
    };
  }, [enabled, principal, queryClient, sessionGovernance, t]);
};
