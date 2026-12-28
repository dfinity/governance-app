import '@/i18n/config';

import { encodeIcrcAccount } from '@icp-sdk/canisters/ledger/icrc';
import { type MaturityDisbursement, NeuronState } from '@icp-sdk/canisters/nns';
import { Principal } from '@icp-sdk/core/principal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';

import {
  cancelPendingDeviceAction,
  DeviceActionCancelledError,
  usePendingDeviceAction,
} from '@hooks/useDeviceAction';
import { QUERY_KEYS } from '@utils/query';
import { mockDisbursement, mockNeuron } from '@fixtures/neuron';
import { LedgerErrorCode } from '@common/ledger/errors';
import { II_SIGNER, type Signer } from '@common/ledger/signer';

import { useDisburseMaturity } from './useDisburseMaturity';
import { useDisburseNeuron } from './useDisburseNeuron';
import { useIncreaseDelay } from './useIncreaseDelay';
import type { LedgerNeuronAction } from './useLedgerNeuronCall';
import { useStakeMaturity } from './useStakeMaturity';
import { useToggleDissolving } from './useToggleDissolving';
import { useToggleMaturityMode } from './useToggleMaturityMode';

const mocks = vi.hoisted(() => ({
  sessionCanister: {
    getNeuron: vi.fn(),
    increaseDissolveDelay: vi.fn(),
    startDissolving: vi.fn(),
    stopDissolving: vi.fn(),
    autoStakeMaturity: vi.fn(),
    stakeMaturity: vi.fn(),
    disburse: vi.fn(),
    disburseMaturity: vi.fn(),
  },
  deviceCanister: {
    increaseDissolveDelay: vi.fn(),
    startDissolving: vi.fn(),
    stopDissolving: vi.fn(),
    autoStakeMaturity: vi.fn(),
    stakeMaturity: vi.fn(),
    disburse: vi.fn(),
    disburseMaturity: vi.fn(),
  },
  getNnsGovernanceCanister: vi.fn(),
  runOnDevice: vi.fn(),
  sessionGeneration: 0,
  event: vi.fn(),
}));

vi.mock('@hooks/governance', () => ({
  useNnsGovernance: () => ({ canister: mocks.sessionCanister, ready: true, authenticated: true }),
}));

vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({
    identity: { getPrincipal: () => ({ toText: () => 'ii-principal' }) },
  }),
}));

vi.mock('@common/canisters', () => ({
  getNnsGovernanceCanister: mocks.getNnsGovernanceCanister,
}));

vi.mock('@common/ledger/deviceQueue', () => ({
  runOnDevice: mocks.runOnDevice,
  getDeviceSessionGeneration: () => mocks.sessionGeneration,
}));

vi.mock('@features/analytics/service', () => ({
  analytics: { event: mocks.event },
}));

const DEVICE = 'aaaaa-aa';
const DEVICE_SIGNER: Signer = { kind: 'ledger', principal: DEVICE };
const NEURON_ID = 7n;
const ACCOUNT = 'd3e13d4777e22367532053190b6c6ccf57444a61337e996242b1abfb52cf92c8';
const OWNER = Principal.fromText('rrkah-fqaaa-aaaaa-aaaaq-cai');
const SUBACCOUNT = Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? 7 : 0));

const SHOWN_NEURON = mockNeuron({
  state: NeuronState.Locked,
  fullNeuron: { maturityE8sEquivalent: 100n, dissolveState: { DissolveDelaySeconds: 50n } },
});

type Method = keyof typeof mocks.deviceCanister;

type Case = {
  name: string;
  /** Renders the hook and returns a function that runs its mutation. */
  setup: () => (signer?: Signer) => Promise<unknown>;
  method: Method;
  args: unknown;
  action: LedgerNeuronAction;
  /** Lines of the approval dialog detail. */
  detail: string[];
};

let queryClient: QueryClient;
let pending: ReturnType<typeof usePendingDeviceAction>;

const renderWithClient = <T,>(hook: () => T) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => {
      pending = usePendingDeviceAction();
      return hook();
    },
    { wrapper },
  );
  return result;
};

const CASES: Case[] = [
  {
    name: 'useIncreaseDelay',
    setup: () => {
      const result = renderWithClient(useIncreaseDelay);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          dissolveDelaySeconds: 170,
          signer,
        });
    },
    method: 'increaseDissolveDelay',
    args: { neuronId: NEURON_ID, additionalDissolveDelaySeconds: 120 },
    action: 'increase_delay',
    detail: ['Neuron 7', 'Additional delay: 2 minutes'],
  },
  {
    name: 'useToggleDissolving (start)',
    setup: () => {
      const result = renderWithClient(useToggleDissolving);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          startDissolving: true,
          signer,
        });
    },
    method: 'startDissolving',
    args: NEURON_ID,
    action: 'start_dissolving',
    detail: ['Neuron 7'],
  },
  {
    name: 'useToggleDissolving (stop)',
    setup: () => {
      const result = renderWithClient(useToggleDissolving);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          startDissolving: false,
          signer,
        });
    },
    method: 'stopDissolving',
    args: NEURON_ID,
    action: 'stop_dissolving',
    detail: ['Neuron 7'],
  },
  {
    name: 'useToggleMaturityMode',
    setup: () => {
      const result = renderWithClient(useToggleMaturityMode);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          autoStake: true,
          signer,
        });
    },
    method: 'autoStakeMaturity',
    args: { neuronId: NEURON_ID, autoStake: true },
    action: 'set_maturity_mode',
    detail: ['Neuron 7', 'Auto-stake maturity: on'],
  },
  {
    name: 'useStakeMaturity',
    setup: () => {
      const result = renderWithClient(useStakeMaturity);
      return (signer) => result.current.mutateAsync({ neuronId: NEURON_ID, signer });
    },
    method: 'stakeMaturity',
    args: { neuronId: NEURON_ID, percentageToStake: 100 },
    action: 'stake_maturity',
    detail: ['Neuron 7', 'Percentage: 100%'],
  },
  {
    name: 'useDisburseNeuron',
    setup: () => {
      const result = renderWithClient(useDisburseNeuron);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          toAccountId: ACCOUNT,
          signer,
        });
    },
    method: 'disburse',
    args: { neuronId: NEURON_ID, toAccountId: ACCOUNT },
    action: 'disburse',
    detail: ['Neuron 7', `To: ${ACCOUNT}`],
  },
  {
    name: 'useDisburseMaturity (ICP destination)',
    setup: () => {
      const result = renderWithClient(useDisburseMaturity);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          destination: { kind: 'icp', accountIdentifier: ACCOUNT },
          percentageToDisburse: 50,
          shownNeuron: SHOWN_NEURON,
          signer,
        });
    },
    method: 'disburseMaturity',
    args: { neuronId: NEURON_ID, percentageToDisburse: 50, toAccountIdentifier: ACCOUNT },
    action: 'disburse_maturity',
    detail: ['Neuron 7', 'Percentage: 50%', `To: ${ACCOUNT}`],
  },
  {
    name: 'useDisburseMaturity (ICRC-1 destination)',
    setup: () => {
      const result = renderWithClient(useDisburseMaturity);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          destination: { kind: 'icrc1', owner: OWNER },
          percentageToDisburse: 100,
          shownNeuron: SHOWN_NEURON,
          signer,
        });
    },
    method: 'disburseMaturity',
    args: {
      neuronId: NEURON_ID,
      percentageToDisburse: 100,
      toAccount: { owner: OWNER, subaccount: undefined },
    },
    action: 'disburse_maturity',
    detail: ['Neuron 7', 'Percentage: 100%', `To: ${OWNER.toText()}`],
  },
  {
    name: 'useDisburseMaturity (ICRC-1 subaccount)',
    setup: () => {
      const result = renderWithClient(useDisburseMaturity);
      return (signer) =>
        result.current.mutateAsync({
          neuronId: NEURON_ID,
          destination: { kind: 'icrc1', owner: OWNER, subaccount: SUBACCOUNT },
          percentageToDisburse: 25,
          shownNeuron: SHOWN_NEURON,
          signer,
        });
    },
    method: 'disburseMaturity',
    args: {
      neuronId: NEURON_ID,
      percentageToDisburse: 25,
      toAccount: { owner: OWNER, subaccount: Array.from(SUBACCOUNT) },
    },
    action: 'disburse_maturity',
    detail: [
      'Neuron 7',
      'Percentage: 25%',
      `To: ${encodeIcrcAccount({ owner: OWNER, subaccount: SUBACCOUNT })}`,
    ],
  },
];

describe.each(CASES)('$name', ({ setup, method, args, action, detail }) => {
  beforeEach(() => {
    queryClient = new QueryClient();
    for (const canister of [mocks.sessionCanister, mocks.deviceCanister]) {
      for (const fn of Object.values(canister)) fn.mockReset().mockResolvedValue(undefined);
    }
    mocks.sessionCanister.getNeuron.mockResolvedValue(SHOWN_NEURON);
    mocks.getNnsGovernanceCanister.mockReset().mockResolvedValue(mocks.deviceCanister);
    mocks.runOnDevice.mockReset().mockImplementation((_principal, call) => call());
    mocks.event.mockReset();
  });

  it('signs with the Internet Identity session by default', async () => {
    const mutate = setup();

    await act(() => mutate());

    expect(mocks.sessionCanister[method]).toHaveBeenCalledWith(args);
    expect(mocks.getNnsGovernanceCanister).not.toHaveBeenCalled();
    expect(mocks.runOnDevice).not.toHaveBeenCalled();
  });

  it('signs with the Ledger device of the signer behind the approval dialog', async () => {
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    let dialog: typeof pending = null;
    mocks.deviceCanister[method].mockImplementation(async () => {
      dialog = pending;
    });
    const mutate = setup();

    await act(() => mutate(DEVICE_SIGNER));

    expect(mocks.runOnDevice).toHaveBeenCalledWith(DEVICE, expect.any(Function));
    expect(mocks.getNnsGovernanceCanister).toHaveBeenCalledWith({ signer: DEVICE_SIGNER });
    expect(mocks.deviceCanister[method]).toHaveBeenCalledWith(args);
    expect(mocks.sessionCanister[method]).not.toHaveBeenCalled();
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
    });
    expect(mocks.event).toHaveBeenCalledWith(AnalyticsEvent.LedgerDeviceAction, { action });
    expect(pending).toBeNull();

    // The dialog was open during the device call, with the values to check on the screen.
    expect(dialog).not.toBeNull();
    render(<>{dialog!.detail}</>);
    for (const line of detail) expect(screen.getByText(line)).toBeTruthy();
  });

  it('stays pending after a cancel and resolves with a refresh on a late approval', async () => {
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    let approve!: () => void;
    mocks.deviceCanister[method].mockReturnValue(
      new Promise<void>((resolve) => {
        approve = resolve;
      }),
    );
    const mutate = setup();

    let run!: Promise<unknown>;
    act(() => {
      run = mutate(DEVICE_SIGNER);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => cancelPendingDeviceAction());
    expect(invalidateQueries).not.toHaveBeenCalled();

    await act(async () => {
      approve();
      await run;
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
    });
  });

  it('rejects when the device call fails and refreshes nothing', async () => {
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    mocks.deviceCanister[method].mockRejectedValue(new Error('rejected'));
    const mutate = setup();

    await act(async () => {
      await expect(mutate(DEVICE_SIGNER)).rejects.toThrow('rejected');
    });

    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(mocks.event).toHaveBeenCalledWith(AnalyticsEvent.LedgerDeviceActionError, {
      action,
      reason: 'unknown',
    });
  });
});

describe.each([
  { signer: II_SIGNER, canister: mocks.sessionCanister },
  { signer: DEVICE_SIGNER, canister: mocks.deviceCanister },
])('a repeated call after a lost reply, signer $signer.kind', ({ signer, canister }) => {
  beforeEach(() => {
    queryClient = new QueryClient();
    for (const mock of [mocks.sessionCanister, mocks.deviceCanister]) {
      for (const fn of Object.values(mock)) fn.mockReset().mockResolvedValue(undefined);
    }
    mocks.sessionCanister.getNeuron.mockResolvedValue(SHOWN_NEURON);
    mocks.getNnsGovernanceCanister.mockReset().mockResolvedValue(mocks.deviceCanister);
    mocks.runOnDevice.mockReset().mockImplementation((_principal, call) => call());
  });

  const increaseDelay = () => {
    const result = renderWithClient(useIncreaseDelay);
    return () =>
      result.current.mutateAsync({
        neuronId: NEURON_ID,
        dissolveDelaySeconds: 170,
        signer,
      });
  };
  const mockDelay = (seconds: bigint) =>
    mocks.sessionCanister.getNeuron.mockResolvedValue(
      mockNeuron({
        state: NeuronState.Locked,
        fullNeuron: { dissolveState: { DissolveDelaySeconds: seconds } },
      }),
    );
  const disburse = () => {
    const result = renderWithClient(useDisburseMaturity);
    return () =>
      result.current.mutateAsync({
        neuronId: NEURON_ID,
        destination: { kind: 'icp', accountIdentifier: ACCOUNT },
        percentageToDisburse: 50,
        shownNeuron: SHOWN_NEURON,
        signer,
      });
  };
  const mockMaturity = (
    maturityE8sEquivalent: bigint,
    maturityDisbursementsInProgress?: MaturityDisbursement[],
  ) =>
    mocks.sessionCanister.getNeuron.mockResolvedValue(
      mockNeuron({ fullNeuron: { maturityE8sEquivalent, maturityDisbursementsInProgress } }),
    );

  it('does not increase a delay that already has the target', async () => {
    mockDelay(170n);

    await act(increaseDelay());

    expect(mocks.sessionCanister.getNeuron).toHaveBeenCalledWith({
      neuronId: NEURON_ID,
      certified: true,
    });
    expect(canister.increaseDissolveDelay).not.toHaveBeenCalled();
  });

  it('increases the delay only by the part that is missing', async () => {
    mockDelay(100n);

    await act(increaseDelay());

    expect(canister.increaseDissolveDelay).toHaveBeenCalledWith({
      neuronId: NEURON_ID,
      additionalDissolveDelaySeconds: 70,
    });
  });

  it('sends nothing when the session cannot read the full neuron', async () => {
    mocks.sessionCanister.getNeuron.mockResolvedValue(undefined);

    for (const run of [increaseDelay(), disburse()]) {
      await act(async () => {
        await expect(run()).rejects.toThrow('Please try again.');
      });
    }

    expect(canister.increaseDissolveDelay).not.toHaveBeenCalled();
    expect(canister.disburseMaturity).not.toHaveBeenCalled();
  });

  it('does not disburse when the maturity went down, and refreshes the neurons', async () => {
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    mockMaturity(50n);

    const run = disburse();
    await act(async () => {
      await expect(run()).rejects.toThrow('The maturity of this neuron changed.');
    });

    expect(canister.disburseMaturity).not.toHaveBeenCalled();
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
    });
  });

  it('disburses when new rewards raised the maturity', async () => {
    mockMaturity(120n);

    await act(disburse());

    expect(canister.disburseMaturity).toHaveBeenCalledOnce();
  });

  it('does not disburse when new rewards hide an earlier disbursement', async () => {
    mockMaturity(120n, [mockDisbursement({ timestampOfDisbursementSeconds: 9n })]);
    const run = disburse();

    await act(async () => {
      await expect(run()).rejects.toThrow('The maturity of this neuron changed.');
    });

    expect(canister.disburseMaturity).not.toHaveBeenCalled();
  });
});

it('does not ask the device for a signature after a cancel during the read', async () => {
  queryClient = new QueryClient();
  mocks.deviceCanister.increaseDissolveDelay.mockReset();
  mocks.deviceCanister.disburseMaturity.mockReset();
  mocks.getNnsGovernanceCanister.mockReset().mockResolvedValue(mocks.deviceCanister);
  mocks.runOnDevice.mockReset().mockImplementation((_principal, call) => call());

  const actions = CASES.filter(({ method }) =>
    ['increaseDissolveDelay', 'disburseMaturity'].includes(method),
  );
  for (const { setup } of actions) {
    mocks.sessionCanister.getNeuron.mockImplementation(async () => {
      cancelPendingDeviceAction();
      return SHOWN_NEURON;
    });
    const mutate = setup();
    await act(async () => {
      await expect(mutate(DEVICE_SIGNER)).rejects.toBeInstanceOf(DeviceActionCancelledError);
    });
  }

  expect(mocks.deviceCanister.increaseDissolveDelay).not.toHaveBeenCalled();
  expect(mocks.deviceCanister.disburseMaturity).not.toHaveBeenCalled();
});

describe('useIncreaseDelay with a Ledger device', () => {
  const locked = (seconds: bigint) =>
    mockNeuron({
      state: NeuronState.Locked,
      fullNeuron: { dissolveState: { DissolveDelaySeconds: seconds } },
    });
  const setup = () => {
    const result = renderWithClient(useIncreaseDelay);
    return () =>
      result.current.mutateAsync({
        neuronId: NEURON_ID,
        dissolveDelaySeconds: 170,
        signer: DEVICE_SIGNER,
      });
  };

  beforeEach(() => {
    queryClient = new QueryClient();
    mocks.deviceCanister.increaseDissolveDelay.mockReset();
    mocks.sessionCanister.getNeuron.mockReset();
    mocks.getNnsGovernanceCanister.mockReset().mockResolvedValue(mocks.deviceCanister);
    mocks.runOnDevice.mockReset().mockImplementation((_principal, call) => call());
  });

  it('shows in the dialog the same increase that the device signs', async () => {
    mocks.sessionCanister.getNeuron.mockResolvedValue(locked(110n));
    let dialog: typeof pending = null;
    mocks.deviceCanister.increaseDissolveDelay.mockImplementation(async () => {
      dialog = pending;
    });

    await act(setup());

    expect(mocks.deviceCanister.increaseDissolveDelay).toHaveBeenCalledWith({
      neuronId: NEURON_ID,
      additionalDissolveDelaySeconds: 60,
    });
    render(<>{dialog!.detail}</>);
    expect(screen.getByText('Additional delay: 1 minute')).toBeTruthy();
  });

  it('asks the device for nothing after a logout during the read', async () => {
    mocks.sessionCanister.getNeuron.mockImplementation(async () => {
      mocks.sessionGeneration += 1;
      return locked(50n);
    });
    const run = setup();

    await act(async () => {
      await expect(run()).rejects.toMatchObject({ code: LedgerErrorCode.SessionClosed });
    });

    expect(mocks.runOnDevice).not.toHaveBeenCalled();
  });

  it('signs nothing when an earlier call reached the target in the queue', async () => {
    mocks.sessionCanister.getNeuron
      .mockResolvedValueOnce(locked(50n))
      .mockResolvedValueOnce(locked(170n));

    await act(setup());

    expect(mocks.deviceCanister.increaseDissolveDelay).not.toHaveBeenCalled();
  });

  it('signs nothing when the shown increase became too large in the queue', async () => {
    mocks.sessionCanister.getNeuron
      .mockResolvedValueOnce(locked(50n))
      .mockResolvedValueOnce(locked(100n));
    const run = setup();

    await act(async () => {
      await expect(run()).rejects.toThrow('Failed to increase dissolve delay.');
    });

    expect(mocks.deviceCanister.increaseDissolveDelay).not.toHaveBeenCalled();
  });
});
