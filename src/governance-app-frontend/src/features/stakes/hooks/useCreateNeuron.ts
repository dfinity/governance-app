import {
  CouldNotClaimNeuronError,
  InsufficientAmountError,
  type NeuronInfo,
  NeuronState,
  type NnsGovernanceCanister,
} from '@icp-sdk/canisters/nns';
import { Principal } from '@icp-sdk/core/principal';
import { isNullish, nonNullish, nowInBigIntNanoSeconds } from '@dfinity/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { getAmountRange, getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';
import {
  buildAdvancedTopicFollowing,
  getConsistentTopicFollowees,
} from '@features/voting/utils/topicFollowing';

import {
  E8Sn,
  ICP_MIN_STAKE_AMOUNT,
  ICP_TRANSACTION_FEE_E8Sn,
  SECONDS_IN_DAY,
} from '@constants/extra';
import { useNnsGovernance } from '@hooks/governance';
import { useIcpLedger } from '@hooks/icpLedger';
import { DeviceActionCancelledError } from '@hooks/useDeviceAction';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { bigIntMul } from '@utils/bigInt';
import { duplicateTransferOf } from '@utils/errors/duplicateTransfer';
import {
  getTransferOutcome,
  TransferOutcome,
  TransferOutcomeError,
} from '@utils/errors/transferOutcome';
import { formatDissolveDelay, isNonEmptyNeuron, isUserController } from '@utils/neuron';
import { failedRefresh, QUERY_KEYS } from '@utils/query';
import { getIcpLedgerCanister, getNnsGovernanceCanister } from '@common/canisters';
import {
  type ApprovedDeviceCallOptions,
  runApprovedDeviceCall,
} from '@common/ledger/approvedDeviceCall';
import { runOnDevice } from '@common/ledger/deviceQueue';
import { getLedgerIdentity } from '@common/ledger/session';
import { II_SIGNER, type Signer } from '@common/ledger/signer';
import { fetchRegisteredDevicePrincipals } from '@common/queries/nnsDapp';

import { StakingWizardCreateNeuronStep } from '../components/stakingWizard/types';
import { claimDeviceStake } from '../utils/claimDeviceStake';
import { createStakeMemo, getStakeAccountIdentifier } from '../utils/ledgerStake';
import {
  clearPendingDeviceStake,
  readPendingDeviceStake,
  writePendingDeviceStake,
} from '../utils/pendingDeviceStake';
import {
  clearPendingSessionStake,
  findPendingSessionStake,
  writePendingSessionStake,
} from '../utils/pendingSessionStake';

type Props = {
  amount: string;
  dissolveDelaySeconds: number;
  autoStakeMaturity: boolean;
  startDissolving: boolean;
  fromSubAccount?: number[];
  selectedAccountId: string;
  /** Who signs the stake. The source account decides. Defaults to the Internet Identity session. */
  signer?: Signer;
};

/** The browser did not save the attempt, so the app sent no ICP. */
class StakeNotSavedError extends Error {}

// New neurons start with this dissolve delay.
const DEFAULT_DISSOLVE_DELAY_SECONDS = SECONDS_IN_DAY * 7;

/**
 * Hook to manage the neuron creation process
 * Handles multi-step creation with retry capability from failed step
 *
 * With a Ledger signer, the device signs the stake transfer (with the stake flag, so the
 * device shows a stake screen), the anonymous governance canister claims the neuron, the
 * device adds the Internet Identity principal as hotkey, and the device signs the
 * controller-only steps (dissolve delay, auto-stake, dissolving). Following keeps the hotkey.
 * Each device call runs through `runApprovedDeviceCall`: in the device queue, behind the
 * approval dialog that opens at its turn.
 *
 * With the session, the transfer and the claim are two calls too. The memo and the `createdAt` are
 * saved before the transfer, so a retry after a lost reply is the same ledger transaction, also
 * after the wizard closes or the page reloads.
 *
 * A device call that the user cancelled in the dialog can still succeed on the device. Every
 * step is safe to run again: a duplicate transfer counts as done, and the controller steps
 * read the neuron first and apply only what is missing.
 *
 * @param params Props - configuration for the new neuron
 * @returns
 *   - mutation properties (mutate, mutateAsync, isPending, error, reset, etc.)
 *   - currentStep: StakingWizardCreateNeuronStep - current/failed step for progress display
 *   - isTransferDone: true once the transfer went through and the claim is still pending
 *   - isTransferUnconfirmed: true if the transfer may have gone through and its reply was lost
 *   - isStakeNotSaved: true if the browser could not save the attempt, so no ICP was sent
 *   - stakedAmount: the amount in ICP, the one of a recovered device stake when there is one
 *   - reset: function to reset both mutation and step state
 */
export function useCreateNeuron(params: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { identity } = useInternetIdentity();
  const { canister: governanceCanister } = useNnsGovernance();
  const { canister: ledgerCanister } = useIcpLedger();
  const signer = params.signer ?? II_SIGNER;

  const [currentStep, setCurrentStep] = useState<StakingWizardCreateNeuronStep>(
    StakingWizardCreateNeuronStep.CreateNeuron,
  );
  const [createdNeuronId, setCreatedNeuronId] = useState<bigint | null>(null);
  // Keep the createdAt value for retry purposes (used for deduplication at the ledger level)
  const [storedCreatedAt, setStoredCreatedAt] = useState<bigint | null>(null);
  // The memo names the sub-account. A retry after a failed claim reuses it.
  const [storedMemo, setStoredMemo] = useState<bigint | null>(null);
  const [isTransferDone, setIsTransferDone] = useState(false);
  // Device stake: the amount of an unclaimed transfer from an earlier wizard session.
  const [recoveredAmount, setRecoveredAmount] = useState<string | null>(null);
  const stakedAmount = recoveredAmount ?? params.amount;

  /**
   * Runs a controller-only call: on the device for a Ledger signer, with the session otherwise.
   * The call checks `signal.aborted` after every await, right before the signature.
   */
  const asController = (
    canister: NnsGovernanceCanister,
    call: (canister: NnsGovernanceCanister, signal: AbortSignal) => Promise<void>,
    options: ApprovedDeviceCallOptions,
  ): Promise<void> =>
    signer.kind === 'ledger'
      ? runApprovedDeviceCall(
          signer.principal,
          async (signal) => {
            const deviceCanister = await getNnsGovernanceCanister({ signer });
            // A cancel during the device connection must not ask for a signature.
            if (signal.aborted) throw new DeviceActionCancelledError();
            await call(deviceCanister, signal);
          },
          options,
        )
      : call(canister, new AbortController().signal);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!governanceCanister || !ledgerCanister || !identity) {
        throw new Error(t(($) => $.stakeWizardModal.errors.stakeFailed));
      }

      let neuronId = createdNeuronId;
      let step = currentStep;

      // A step can be done already: a cancelled device call can still succeed, and an earlier
      // attempt can lose its reply. So each controller step reads the neuron and applies only what
      // is missing, for a device inside its queue, after the pending call settled. A first attempt
      // of the session needs no read. The session reads as hotkey or controller.
      let isResumed = step !== StakingWizardCreateNeuronStep.CreateNeuron;
      const readNeuron = (id: bigint): Promise<NeuronInfo | undefined> =>
        signer.kind === 'ledger' || isResumed
          ? governanceCanister.getNeuron({ certified: true, neuronId: id })
          : Promise.resolve(undefined);

      // Step 1: Create neuron
      // The transfer funds a governance sub-account, then the claim makes a neuron from it.
      if (step === StakingWizardCreateNeuronStep.CreateNeuron) {
        const createdAt = storedCreatedAt ?? nowInBigIntNanoSeconds();
        setStoredCreatedAt(createdAt);

        if (signer.kind === 'ledger') {
          // The device signs the transfer and cannot sign the claim. The two calls are
          // separate, so a failed claim keeps the memo and retries without a second transfer.
          const controller = Principal.fromText(signer.principal);
          const claim = (memo: bigint) => claimDeviceStake({ controller, memo });

          // An earlier wizard session signed a transfer and did not claim it. Claim it first:
          // the ICP already sits in its sub-account. The claim waits in the device queue, so a
          // cancelled transfer that the device still signs lands before the claim reads it.
          const pending =
            storedMemo === null ? readPendingDeviceStake(signer.principal) : undefined;
          if (nonNullish(pending)) {
            const recoveredId = await runOnDevice(signer.principal, () =>
              claim(BigInt(pending.memo)),
            );
            clearPendingDeviceStake(signer.principal, pending.memo);
            if (nonNullish(recoveredId)) {
              neuronId = recoveredId;
              setRecoveredAmount(pending.amount);
            }
          }

          if (isNullish(neuronId)) {
            const memo = storedMemo ?? createStakeMemo();
            setStoredMemo(memo);

            if (!isTransferDone) {
              // Kept until the claim succeeds, so a closed wizard or a reload can still claim.
              // Written before the signature: the device can sign after a cancelled dialog.
              const isSaved = writePendingDeviceStake(signer.principal, {
                memo: memo.toString(),
                amount: params.amount,
              });
              // Only the memo leads to the ICP of the sub-account, so a reload must not lose it.
              if (!isSaved && storedMemo === null) {
                clearPendingDeviceStake(signer.principal, memo.toString());
                setStoredCreatedAt(null);
                setStoredMemo(null);
                throw new StakeNotSavedError(t(($) => $.stakeWizardModal.errors.storageBlocked));
              }
              await runApprovedDeviceCall(
                signer.principal,
                async (signal) => {
                  const deviceIdentity = await getLedgerIdentity(signer.principal);
                  const deviceLedger = await getIcpLedgerCanister({ signer });
                  // A cancel during the device connection must not ask for a signature.
                  if (signal.aborted) throw new DeviceActionCancelledError();
                  // Set right before the call, so a failure before the signature does not
                  // leak the stake screen into the next transfer.
                  deviceIdentity.flagUpcomingStakeNeuron();
                  try {
                    await deviceLedger.transfer({
                      memo,
                      amount: bigIntMul(E8Sn, Number(params.amount)),
                      to: getStakeAccountIdentifier({ controller, memo }),
                      createdAt,
                      fee: ICP_TRANSACTION_FEE_E8Sn,
                    });
                  } catch (error: unknown) {
                    // The device signed an earlier attempt after its dialog was cancelled.
                    if (duplicateTransferOf(error) === undefined) throw error;
                  }
                },
                {
                  description: t(($) => $.stakeWizardModal.ledgerDevice.approve.transfer),
                  detail: t(($) => $.common.inIcp, { value: params.amount }),
                },
              ).catch((error: unknown) => {
                // The ledger rejected this transfer, for example as too old. The retry starts
                // over: it claims the recorded memo first, in case an earlier attempt was
                // signed late, then transfers with a new memo and a new createdAt.
                const outcome = getTransferOutcome(error, storedMemo !== null);
                if (outcome === TransferOutcome.Rejected || outcome === TransferOutcome.Expired) {
                  setStoredCreatedAt(null);
                  setStoredMemo(null);
                }
                if (outcome === TransferOutcome.Unknown) {
                  throw new TransferOutcomeError(
                    t(($) => $.errors.transferUnconfirmed),
                    error,
                  );
                }
                throw error;
              });
              setIsTransferDone(true);
            }

            neuronId = (await claim(memo)) ?? null;
            if (isNullish(neuronId)) throw new CouldNotClaimNeuronError();
            clearPendingDeviceStake(signer.principal, memo.toString());
            setIsTransferDone(false);
          }
          step = StakingWizardCreateNeuronStep.AddHotkey;
        } else {
          const controller = identity.getPrincipal();
          const principal = controller.toText();
          const stake = bigIntMul(E8Sn, Number(params.amount));
          if (stake < bigIntMul(E8Sn, ICP_MIN_STAKE_AMOUNT))
            throw new InsufficientAmountError(stake);

          const source = {
            principal,
            amount: params.amount,
            fromSubAccount: params.fromSubAccount?.join(',') ?? '',
          };
          const earlier =
            storedMemo === null ? findPendingSessionStake(source) : { memo: storedMemo, createdAt };
          const attempt = earlier ?? { memo: createStakeMemo(), createdAt };
          const { memo } = attempt;
          const claim = () => claimDeviceStake({ controller, memo, canister: governanceCanister });
          const forgetAttempt = () => {
            clearPendingSessionStake(memo.toString());
            setStoredCreatedAt(null);
            setStoredMemo(null);
          };
          isResumed = nonNullish(earlier);
          setStoredCreatedAt(attempt.createdAt);
          setStoredMemo(memo);

          if (!isTransferDone) {
            // Kept until the claim succeeds, so a closed wizard or a reload can still claim.
            const isSaved = writePendingSessionStake(memo.toString(), {
              ...source,
              createdAt: attempt.createdAt.toString(),
            });
            // Only the memo leads to the ICP of the sub-account, so a reload must not lose it.
            if (!isSaved && !isResumed) {
              forgetAttempt();
              throw new StakeNotSavedError(t(($) => $.stakeWizardModal.errors.storageBlocked));
            }
            try {
              await ledgerCanister.transfer({
                memo,
                amount: stake,
                fromSubAccount: params.fromSubAccount,
                to: getStakeAccountIdentifier({ controller, memo }),
                createdAt: attempt.createdAt,
                fee: ICP_TRANSACTION_FEE_E8Sn,
              });
            } catch (error: unknown) {
              // A duplicate is an earlier attempt that landed and lost its reply: go on to the claim.
              const outcome =
                duplicateTransferOf(error) === undefined
                  ? getTransferOutcome(error, isResumed)
                  : undefined;
              // The ledger refuses an expired transfer from now on, so the sub-account has its final
              // answer: an earlier attempt funded it, or no attempt ever will.
              if (outcome === TransferOutcome.Expired) neuronId = (await claim()) ?? null;
              if (outcome === TransferOutcome.Unknown) {
                throw new TransferOutcomeError(
                  t(($) => $.errors.transferUnconfirmed),
                  error,
                );
              }
              if (outcome !== undefined && isNullish(neuronId)) {
                forgetAttempt();
                throw error;
              }
            }
            setIsTransferDone(true);
          }

          neuronId ??= (await claim()) ?? null;
          if (isNullish(neuronId)) throw new CouldNotClaimNeuronError();
          clearPendingSessionStake(memo.toString());
          setIsTransferDone(false);
          step = StakingWizardCreateNeuronStep.SetDissolveDelay;
        }
        setCreatedNeuronId(neuronId);
        setCurrentStep(step);
      }

      if (!neuronId) {
        throw new Error('Neuron ID not available.');
      }
      const id = neuronId;

      // Step 1b (Ledger device only): the device adds this app as hotkey, so the neuron shows in
      // the neurons list and the following step can sign with the session.
      if (step === StakingWizardCreateNeuronStep.AddHotkey) {
        const hotkey = identity.getPrincipal();
        await asController(
          governanceCanister,
          async (canister, signal) => {
            const hotKeys = (await readNeuron(id))?.fullNeuron?.hotKeys ?? [];
            // A cancel during the read must not ask for a signature.
            if (signal.aborted) throw new DeviceActionCancelledError();
            if (hotKeys.includes(hotkey.toText())) return;
            await canister.addHotkey({ neuronId: id, principal: hotkey });
          },
          {
            description: t(($) => $.stakeWizardModal.ledgerDevice.approve.hotkey),
            detail: hotkey.toText(),
          },
        );
        step = StakingWizardCreateNeuronStep.SetDissolveDelay;
        setCurrentStep(step);
      }

      // Step 2: Set dissolve delay
      // The increase is additive, so read the current delay first: a new neuron starts with
      // 7 days, and a retry after a cancelled device call may find the target already set.
      if (step === StakingWizardCreateNeuronStep.SetDissolveDelay) {
        await asController(
          governanceCanister,
          async (canister, signal) => {
            const currentDelay = Number(
              (await readNeuron(id))?.dissolveDelaySeconds ?? DEFAULT_DISSOLVE_DELAY_SECONDS,
            );
            const additionalDissolveDelaySeconds = params.dissolveDelaySeconds - currentDelay;
            if (signal.aborted) throw new DeviceActionCancelledError();
            if (additionalDissolveDelaySeconds <= 0) return;
            await canister.increaseDissolveDelay({ neuronId: id, additionalDissolveDelaySeconds });
          },
          {
            description: t(($) => $.stakeWizardModal.ledgerDevice.approve.dissolveDelay),
            detail: formatDissolveDelay({
              seconds: BigInt(params.dissolveDelaySeconds),
              i18n: t(($) => $.common.durationUnits, { returnObjects: true }),
            }),
          },
        );
        step = StakingWizardCreateNeuronStep.SetAutoStakeMaturity;
        setCurrentStep(step);
      }

      // Step 3: Set auto-stake maturity (if enabled)
      if (step === StakingWizardCreateNeuronStep.SetAutoStakeMaturity) {
        if (params.autoStakeMaturity) {
          await asController(
            governanceCanister,
            async (canister, signal) => {
              const applied = (await readNeuron(id))?.fullNeuron?.autoStakeMaturity;
              if (signal.aborted) throw new DeviceActionCancelledError();
              if (applied) return;
              await canister.autoStakeMaturity({ neuronId: id, autoStake: true });
            },
            { description: t(($) => $.stakeWizardModal.ledgerDevice.approve.autoStake) },
          );
        }
        step = StakingWizardCreateNeuronStep.StartDissolving;
        setCurrentStep(step);
      }

      // Step 4: Start dissolving (if enabled). A neuron that already dissolves rejects the call.
      if (step === StakingWizardCreateNeuronStep.StartDissolving) {
        if (params.startDissolving) {
          await asController(
            governanceCanister,
            async (canister, signal) => {
              const state = (await readNeuron(id))?.state;
              if (signal.aborted) throw new DeviceActionCancelledError();
              if (state === NeuronState.Dissolving) return;
              await canister.startDissolving(id);
            },
            { description: t(($) => $.stakeWizardModal.ledgerDevice.approve.startDissolving) },
          );
        }
        step = StakingWizardCreateNeuronStep.SetFollowing;
        setCurrentStep(step);
      }

      // Step 5: Set following automatically. The session signs it as controller or hotkey:
      // the device cannot sign `set_following`.
      if (step === StakingWizardCreateNeuronStep.SetFollowing) {
        // Every registered device counts, also in a browser that cannot sign with it.
        const [userNeurons, ledgerPrincipals] = await Promise.all([
          governanceCanister.listNeurons({
            includeEmptyNeurons: false,
            includePublicNeurons: true,
            certified: true,
          }),
          fetchRegisteredDevicePrincipals(queryClient),
        ]);

        // Copy only from the user's own neurons that the app lists. `listNeurons` also returns
        // neurons where the user is only a hotkey, and a stranger can add any principal as hotkey.
        const principalId = identity.getPrincipal().toText();
        const otherNeurons = userNeurons.filter(
          (n) =>
            n.neuronId !== id &&
            isNonEmptyNeuron(n) &&
            isUserController({ neuron: n, principalId, ledgerPrincipals }),
        );

        if (otherNeurons.length > 0) {
          const consistentFollowees = getConsistentTopicFollowees(otherNeurons);
          if (consistentFollowees) {
            const topicFollowing = buildAdvancedTopicFollowing(consistentFollowees);
            await governanceCanister.setFollowing({ neuronId: id, topicFollowing });
          }
        }

        step = StakingWizardCreateNeuronStep.Done;
        setCurrentStep(step);
      }

      const balanceQueryKey = [QUERY_KEYS.ICP_LEDGER.ACCOUNT_BALANCE, params.selectedAccountId];

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: balanceQueryKey }),
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS] }),
      ]).catch(failedRefresh);
    },
    onSuccess: () => {
      if (signer.kind !== 'ledger') return;
      analytics.event(AnalyticsEvent.LedgerDeviceStake, {
        amount_range: getAmountRange(Number(stakedAmount)),
      });
    },
    onError: (error) => {
      if (signer.kind !== 'ledger') return;
      analytics.event(AnalyticsEvent.LedgerDeviceStakeError, { reason: getErrorReason(error) });
    },
  });

  const reset = () => {
    mutation.reset();
    setCurrentStep(StakingWizardCreateNeuronStep.CreateNeuron);
    setCreatedNeuronId(null);
    setStoredCreatedAt(null);
    setStoredMemo(null);
    setIsTransferDone(false);
    setRecoveredAmount(null);
  };

  return {
    ...mutation,
    currentStep,
    isTransferDone,
    isTransferUnconfirmed: mutation.error instanceof TransferOutcomeError,
    isStakeNotSaved: mutation.error instanceof StakeNotSavedError,
    stakedAmount,
    reset,
  };
}
