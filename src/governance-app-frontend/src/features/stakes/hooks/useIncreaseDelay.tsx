import type { NnsGovernanceCanister } from '@icp-sdk/canisters/nns';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';
import { DeviceActionDetail } from '@features/ledger/components/DeviceActionDetail';
import { STAKING_WIZARD_DISSOLVE_DELAY_OPTIONS } from '@features/stakes/components/stakingWizard/constants';

import { useNnsGovernance } from '@hooks/governance';
import { DeviceActionCancelledError } from '@hooks/useDeviceAction';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { formatDissolveDelay, getNeuronDissolveDelaySeconds } from '@utils/neuron';
import { failedRefresh, QUERY_KEYS } from '@utils/query';
import { getDeviceSessionGeneration } from '@common/ledger/deviceQueue';
import { LedgerDeviceError, LedgerErrorCode } from '@common/ledger/errors';
import { II_SIGNER, type Signer } from '@common/ledger/signer';

import { useLedgerNeuronCall } from './useLedgerNeuronCall';

type IncreaseDelayParams = {
  neuronId: bigint;
  dissolveDelaySeconds: number;
  /** Who signs the call. The neuron controller. Defaults to the Internet Identity session. */
  signer?: Signer;
};

/**
 * Hook to increase dissolve delay on an existing neuron.
 * The dissolve delay can only be increased, never decreased.
 * A Ledger signer prompts the device for one approval.
 */
export function useIncreaseDelay() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { identity } = useInternetIdentity();
  const { canister: governanceCanister } = useNnsGovernance();
  const runLedgerCall = useLedgerNeuronCall();

  return useMutation({
    mutationFn: async ({ signer = II_SIGNER, ...params }: IncreaseDelayParams) => {
      if (!governanceCanister || !identity) {
        throw new Error(t(($) => $.neuronDetailModal.increaseDelay.errors.failed));
      }

      // The increase is additive, and the delay on the screen can be old, for example after an
      // attempt that succeeded but whose reply was lost. So measure the increase from the
      // certified delay. The session reads, because the device would ask for one more approval.
      const readMissingDelay = async (): Promise<number> => {
        const neuron = await governanceCanister.getNeuron({
          neuronId: params.neuronId,
          certified: true,
        });
        if (!neuron?.fullNeuron) {
          throw new Error(t(($) => $.neuronDetailModal.increaseDelay.errors.failed));
        }
        return params.dissolveDelaySeconds - Number(getNeuronDissolveDelaySeconds(neuron));
      };
      const increaseDelay = (canister: NnsGovernanceCanister) =>
        canister.increaseDissolveDelay({
          neuronId: params.neuronId,
          additionalDissolveDelaySeconds: additional,
        });

      const refresh = () =>
        queryClient
          .invalidateQueries({
            queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
          })
          .catch(failedRefresh);

      const generation = getDeviceSessionGeneration();
      const additional = await readMissingDelay();
      // A logout during the read must not open a device request in the next session.
      if (signer.kind === 'ledger' && generation !== getDeviceSessionGeneration()) {
        throw new LedgerDeviceError(LedgerErrorCode.SessionClosed);
      }
      if (additional <= 0) {
        await refresh();
        return;
      }

      if (signer.kind === 'ledger') {
        await runLedgerCall(
          async (canister, signal) => {
            // An earlier call can finish while this one waits in the queue of the device. The
            // dialog shows `additional`, so the device must sign that value or nothing.
            const missing = await readMissingDelay();
            if (signal.aborted) throw new DeviceActionCancelledError();
            if (missing > 0) {
              if (missing < additional) {
                throw new Error(t(($) => $.neuronDetailModal.increaseDelay.errors.failed));
              }
              await increaseDelay(canister);
            }
            await refresh();
          },
          {
            principal: signer.principal,
            action: 'increase_delay',
            description: t(($) => $.common.ledgerApproval.increaseDelay),
            detail: (
              <DeviceActionDetail
                lines={[
                  t(($) => $.common.ledgerApproval.neuron, { neuronId: String(params.neuronId) }),
                  t(($) => $.common.ledgerApproval.additionalDelay, {
                    delay: formatDissolveDelay({
                      seconds: BigInt(additional),
                      i18n: t(($) => $.common.durationUnits, { returnObjects: true }),
                    }),
                  }),
                ]}
              />
            ),
          },
        );
      } else {
        await increaseDelay(governanceCanister);
        await refresh();
      }
    },
    onSuccess: (_, params) => {
      analytics.event(AnalyticsEvent.NeuronIncreaseDelay, {
        dissolve_delay:
          STAKING_WIZARD_DISSOLVE_DELAY_OPTIONS.find(
            (option) => option.value === params.dissolveDelaySeconds,
          )?.labelKey ?? 'custom',
      });
    },
    onError: (error) => {
      analytics.event(AnalyticsEvent.NeuronIncreaseDelayError, { reason: getErrorReason(error) });
    },
  });
}
