import '@/i18n/config';

import { UnrecognizedTypeError } from '@icp-sdk/canisters/nns';
import { Principal } from '@icp-sdk/core/principal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { QUERY_KEYS } from '@utils/query';

import { useClaimPendingDeviceStakes } from './useClaimPendingDeviceStakes';

const DEVICE = 'aaaaa-aa';
const OTHER = 'rrkah-fqaaa-aaaaa-aaaaq-cai';

const SESSION = 'qaa6y-5yaaa-aaaaa-aaafa-cai';

const mocks = vi.hoisted(() => ({
  claimOrRefreshNeuronFromAccount: vi.fn(),
  getAnonymousNnsGovernanceCanister: vi.fn(),
  claimOrRefreshNeuron: vi.fn(),
  readAllPendingDeviceStakes: vi.fn(),
  clearPendingDeviceStake: vi.fn(),
  readAllPendingDeviceTopUps: vi.fn(),
  clearPendingDeviceTopUp: vi.fn(),
  successNotification: vi.fn(),
  runOnDevice: vi.fn(),
  readAllPendingSessionStakes: vi.fn(),
  clearPendingSessionStake: vi.fn(),
  writePendingDeviceTopUp: vi.fn(),
  sessionGovernance: { claimOrRefreshNeuron: vi.fn(), claimOrRefreshNeuronFromAccount: vi.fn() },
  authenticated: false,
}));

vi.mock('@common/canisters', () => ({
  getAnonymousNnsGovernanceCanister: mocks.getAnonymousNnsGovernanceCanister,
}));
vi.mock('../utils/pendingDeviceStake', () => ({
  readAllPendingDeviceStakes: mocks.readAllPendingDeviceStakes,
  clearPendingDeviceStake: mocks.clearPendingDeviceStake,
}));
vi.mock('../utils/pendingDeviceTopUp', () => ({
  readAllPendingDeviceTopUps: mocks.readAllPendingDeviceTopUps,
  readPendingDeviceTopUp: (key: string) => mocks.readAllPendingDeviceTopUps()[key],
  writePendingDeviceTopUp: mocks.writePendingDeviceTopUp,
  clearPendingDeviceTopUp: mocks.clearPendingDeviceTopUp,
}));
vi.mock('../utils/pendingSessionStake', () => ({
  readAllPendingSessionStakes: mocks.readAllPendingSessionStakes,
  clearPendingSessionStake: mocks.clearPendingSessionStake,
}));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: { getPrincipal: () => ({ toText: () => SESSION }) } }),
}));
vi.mock('@utils/notification', () => ({ successNotification: mocks.successNotification }));
vi.mock('@common/ledger/deviceQueue', () => ({ runOnDevice: mocks.runOnDevice }));
vi.mock('@hooks/governance', () => ({
  useNnsGovernance: () => ({
    canister: mocks.sessionGovernance,
    authenticated: mocks.authenticated,
  }),
}));

const renderClaim = (enabled = true) => {
  const queryClient = new QueryClient();
  const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return {
    ...renderHook(() => useClaimPendingDeviceStakes(enabled), { wrapper }),
    invalidateQueries,
  };
};

describe('useClaimPendingDeviceStakes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = false;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.getAnonymousNnsGovernanceCanister.mockResolvedValue({
      claimOrRefreshNeuronFromAccount: mocks.claimOrRefreshNeuronFromAccount,
      claimOrRefreshNeuron: mocks.claimOrRefreshNeuron,
    });
    mocks.readAllPendingDeviceStakes.mockReturnValue({});
    mocks.readAllPendingDeviceTopUps.mockReturnValue({});
    mocks.readAllPendingSessionStakes.mockReturnValue({});
    mocks.runOnDevice.mockImplementation((_principal: string, call: () => Promise<unknown>) =>
      call(),
    );
  });

  it('does nothing without a record', async () => {
    renderClaim();

    await waitFor(() => expect(mocks.readAllPendingDeviceStakes).toHaveBeenCalled());
    expect(mocks.getAnonymousNnsGovernanceCanister).not.toHaveBeenCalled();
  });

  it('claims each record anonymously, forgets it, and tells the user about a claimed neuron', async () => {
    mocks.readAllPendingDeviceStakes.mockReturnValue({
      [DEVICE]: { memo: '7', amount: '25' },
      [OTHER]: { memo: '8', amount: '1' },
    });
    mocks.claimOrRefreshNeuronFromAccount
      .mockResolvedValueOnce(42n)
      .mockResolvedValueOnce(undefined);
    const { invalidateQueries } = renderClaim();

    await waitFor(() => expect(mocks.clearPendingDeviceStake).toHaveBeenCalledTimes(2));
    expect(mocks.clearPendingDeviceStake).toHaveBeenCalledWith(DEVICE, '7');
    // Each claim waits in the queue of its device, behind a transfer the device may still sign.
    expect(mocks.runOnDevice).toHaveBeenCalledWith(DEVICE, expect.any(Function));
    expect(mocks.runOnDevice).toHaveBeenCalledWith(OTHER, expect.any(Function));
    expect(mocks.claimOrRefreshNeuronFromAccount).toHaveBeenCalledWith({
      controller: Principal.fromText(DEVICE),
      memo: 7n,
    });
    await waitFor(() => expect(mocks.successNotification).toHaveBeenCalledTimes(1));
    expect(mocks.successNotification.mock.calls[0][0].description).toContain('25 ICP');
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
    });
  });

  it('forgets a record whose sub-account holds no ICP', async () => {
    mocks.readAllPendingDeviceStakes.mockReturnValue({ [DEVICE]: { memo: '7', amount: '25' } });
    mocks.claimOrRefreshNeuronFromAccount.mockRejectedValue(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"not enough funds","error_type":14}}]}',
      ),
    );
    renderClaim();

    await waitFor(() => expect(mocks.clearPendingDeviceStake).toHaveBeenCalledWith(DEVICE, '7'));
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('keeps a record whose claim answered with another governance error', async () => {
    mocks.readAllPendingDeviceStakes.mockReturnValue({ [DEVICE]: { memo: '7', amount: '25' } });
    mocks.claimOrRefreshNeuronFromAccount.mockRejectedValue(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_type":10}}]}',
      ),
    );
    renderClaim();

    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(mocks.clearPendingDeviceStake).not.toHaveBeenCalled();
  });

  it('refreshes the neurons of the top-ups that no view refreshed, and forgets them', async () => {
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      'key-a': { neuronId: '42', amount: '5', createdAt: '1', transferred: true },
      'key-b': { neuronId: '43', amount: '6', createdAt: '1', transferred: true },
    });
    mocks.claimOrRefreshNeuron.mockResolvedValueOnce(42n).mockRejectedValueOnce(new Error('x'));
    const { invalidateQueries } = renderClaim();

    await waitFor(() => expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledTimes(2));
    expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledWith({
      neuronId: 42n,
      by: { NeuronIdOrSubaccount: {} },
    });
    await waitFor(() => expect(mocks.clearPendingDeviceTopUp).toHaveBeenCalledWith('key-a', '1'));
    expect(mocks.clearPendingDeviceTopUp).not.toHaveBeenCalledWith('key-b', '1');
    await waitFor(() => expect(mocks.successNotification).toHaveBeenCalledTimes(1));
    expect(mocks.successNotification.mock.calls[0][0].description).toContain('5 ICP');
    expect(invalidateQueries).toHaveBeenCalled();
  });

  it('keeps a record whose claim failed', async () => {
    mocks.readAllPendingDeviceStakes.mockReturnValue({ [DEVICE]: { memo: '7', amount: '25' } });
    mocks.claimOrRefreshNeuronFromAccount.mockRejectedValue(new Error('offline'));
    renderClaim();

    await waitFor(() => expect(mocks.claimOrRefreshNeuronFromAccount).toHaveBeenCalled());
    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(mocks.clearPendingDeviceStake).not.toHaveBeenCalled();
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('refreshes the neuron of an unconfirmed top-up, and marks only the old record', async () => {
    const now = BigInt(Date.now()) * 1_000_000n;
    const twoDays = 2n * 24n * 60n * 60n * 1_000_000_000n;
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      young: { neuronId: '42', amount: '5', createdAt: now.toString(), transferred: false },
      old: {
        neuronId: '43',
        amount: '6',
        createdAt: (now - twoDays).toString(),
        transferred: false,
      },
    });
    renderClaim();

    await waitFor(() =>
      expect(mocks.writePendingDeviceTopUp).toHaveBeenCalledWith(
        'old',
        expect.objectContaining({
          createdAt: (now - twoDays).toString(),
          refreshedAfterExpiry: true,
        }),
      ),
    );
    expect(mocks.writePendingDeviceTopUp).toHaveBeenCalledTimes(1);
    // The record stays: the same top-up sent again must warn the user first.
    expect(mocks.clearPendingDeviceTopUp).not.toHaveBeenCalled();
    // A transfer that landed right before a reload is in the neuron after the refresh.
    expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledTimes(2);
    expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledWith({
      neuronId: 42n,
      by: { NeuronIdOrSubaccount: {} },
    });
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('keeps every top-up record when an anonymous refresh adds nothing', async () => {
    const now = BigInt(Date.now()) * 1_000_000n;
    const twoDays = 2n * 24n * 60n * 60n * 1_000_000_000n;
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      small: { neuronId: '42', amount: '0.5', createdAt: '1', transferred: true },
      old: {
        neuronId: '43',
        amount: '6',
        createdAt: (now - twoDays).toString(),
        transferred: false,
      },
    });
    mocks.claimOrRefreshNeuron.mockRejectedValue(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"Only the controller can refresh neuron 42 unless its account balance is below its stake or exceeds it by at least the minimum stake (100000000 e8s).","error_type":11}}]}',
      ),
    );
    renderClaim();

    await waitFor(() => expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledTimes(2));
    // The pass ends after its calls: wait one tick before reading what it cleared.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.clearPendingDeviceTopUp).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('leaves an old unconfirmed top-up to the controller when the signed-in refresh is refused', async () => {
    mocks.authenticated = true;
    const now = BigInt(Date.now()) * 1_000_000n;
    const twoDays = 2n * 24n * 60n * 60n * 1_000_000_000n;
    const old = (now - twoDays).toString();
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      old: { neuronId: '43', amount: '6', createdAt: old, transferred: false },
    });
    mocks.sessionGovernance.claimOrRefreshNeuron.mockRejectedValue(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"Only the controller can refresh neuron 42 unless its account balance is below its stake or exceeds it by at least the minimum stake (100000000 e8s).","error_type":11}}]}',
      ),
    );
    renderClaim();

    await waitFor(() =>
      expect(mocks.sessionGovernance.claimOrRefreshNeuron).toHaveBeenCalledTimes(1),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.writePendingDeviceTopUp).not.toHaveBeenCalled();
    expect(mocks.clearPendingDeviceTopUp).not.toHaveBeenCalled();
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('does not refresh a marked top-up on each page load', async () => {
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      old: {
        neuronId: '43',
        amount: '6',
        createdAt: '1',
        transferred: false,
        refreshedAfterExpiry: true,
      },
      other: { neuronId: '44', amount: '6', createdAt: '1', transferred: true },
    });
    renderClaim();

    await waitFor(() => expect(mocks.clearPendingDeviceTopUp).toHaveBeenCalledWith('other', '1'));
    expect(mocks.claimOrRefreshNeuron).toHaveBeenCalledTimes(1);
  });

  it('forgets a transferred top-up of at least 1 ICP that another refresh added', async () => {
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      settled: { neuronId: '42', amount: '5', createdAt: '1', transferred: true },
    });
    mocks.claimOrRefreshNeuron.mockRejectedValue(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"Only the controller can refresh neuron 42 unless its account balance is below its stake or exceeds it by at least the minimum stake (100000000 e8s).","error_type":11}}]}',
      ),
    );
    renderClaim();

    await waitFor(() => expect(mocks.clearPendingDeviceTopUp).toHaveBeenCalledWith('settled', '1'));
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  it('refreshes the top-ups with the signed-in session', async () => {
    mocks.authenticated = true;
    mocks.sessionGovernance.claimOrRefreshNeuron.mockResolvedValue(42n);
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      small: { neuronId: '42', amount: '0.5', createdAt: '1', transferred: true },
    });
    renderClaim();

    await waitFor(() => expect(mocks.clearPendingDeviceTopUp).toHaveBeenCalledWith('small', '1'));
    expect(mocks.sessionGovernance.claimOrRefreshNeuron).toHaveBeenCalledWith({
      neuronId: 42n,
      by: { NeuronIdOrSubaccount: {} },
    });
    expect(mocks.claimOrRefreshNeuron).not.toHaveBeenCalled();
  });

  it('runs a signed-in pass after an anonymous pass when the session signs in', async () => {
    let refuse!: (error: unknown) => void;
    mocks.claimOrRefreshNeuron.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );
    mocks.sessionGovernance.claimOrRefreshNeuron.mockResolvedValue(42n);
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      small: { neuronId: '42', amount: '0.5', createdAt: '1', transferred: true },
    });
    const { rerender } = renderClaim();
    await waitFor(() => expect(mocks.claimOrRefreshNeuron).toHaveBeenCalled());

    mocks.authenticated = true;
    rerender();
    refuse(
      new UnrecognizedTypeError(
        'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"Only the controller can refresh neuron 42 unless its account balance is below its stake or exceeds it by at least the minimum stake (100000000 e8s).","error_type":11}}]}',
      ),
    );

    await waitFor(() => expect(mocks.clearPendingDeviceTopUp).toHaveBeenCalledWith('small', '1'));
    expect(mocks.sessionGovernance.claimOrRefreshNeuron).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocks.successNotification).toHaveBeenCalledTimes(1));
  });

  it('reloads the neurons after it refreshes an unconfirmed top-up, with no toast', async () => {
    mocks.readAllPendingDeviceTopUps.mockReturnValue({
      young: {
        neuronId: '42',
        amount: '5',
        createdAt: Date.now().toString() + '000000',
        transferred: false,
      },
    });
    mocks.claimOrRefreshNeuron.mockResolvedValue(42n);
    const { invalidateQueries } = renderClaim();

    await waitFor(() =>
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS],
      }),
    );
    expect(mocks.successNotification).not.toHaveBeenCalled();
  });

  describe('the stakes of the session', () => {
    const now = BigInt(Date.now()) * 1_000_000n;
    const stake = (createdAt = now) => ({
      principal: SESSION,
      amount: '25',
      fromSubAccount: '',
      createdAt: createdAt.toString(),
    });
    const emptyAccount = new UnrecognizedTypeError(
      'Unrecognized ClaimOrRefresh error in {"command":[{"Error":{"error_message":"not enough funds","error_type":14}}]}',
    );

    it('claims a stake whose reply was lost, forgets it, and tells the user', async () => {
      mocks.authenticated = true;
      mocks.readAllPendingSessionStakes.mockReturnValue({ '7': stake() });
      mocks.sessionGovernance.claimOrRefreshNeuronFromAccount.mockResolvedValue(42n);
      const { invalidateQueries } = renderClaim();

      await waitFor(() => expect(mocks.successNotification).toHaveBeenCalledTimes(1));
      expect(mocks.sessionGovernance.claimOrRefreshNeuronFromAccount).toHaveBeenCalledWith({
        controller: Principal.fromText(SESSION),
        memo: 7n,
      });
      expect(mocks.clearPendingSessionStake).toHaveBeenCalledWith('7');
      expect(mocks.successNotification.mock.calls[0][0].description).toContain('25 ICP');
      expect(invalidateQueries).toHaveBeenCalled();
    });

    it('keeps a young record whose transfer did not land yet, and drops an expired one', async () => {
      mocks.authenticated = true;
      const twoDays = 2n * 24n * 60n * 60n * 1_000_000_000n;
      mocks.readAllPendingSessionStakes.mockReturnValue({
        '7': stake(),
        '8': stake(now - twoDays),
      });
      mocks.sessionGovernance.claimOrRefreshNeuronFromAccount.mockRejectedValue(emptyAccount);
      renderClaim();

      await waitFor(() => expect(mocks.clearPendingSessionStake).toHaveBeenCalledWith('8'));
      expect(mocks.clearPendingSessionStake).not.toHaveBeenCalledWith('7');
      expect(mocks.successNotification).not.toHaveBeenCalled();
    });

    it('keeps the records that expire while their call runs', async () => {
      mocks.authenticated = true;
      // The ledger window of 24 hours, plus one hour for a browser clock that is wrong.
      const expiry = 25n * 60n * 60n * 1_000_000_000n;
      const almostExpired = now - expiry + 60_000_000_000n;
      mocks.readAllPendingSessionStakes.mockReturnValue({ '7': stake(almostExpired) });
      mocks.readAllPendingDeviceTopUps.mockReturnValue({
        topUp: {
          neuronId: '42',
          amount: '5',
          createdAt: almostExpired.toString(),
          transferred: false,
        },
      });
      const clock = vi.spyOn(Date, 'now');
      const start = Number(now / 1_000_000n);
      clock.mockReturnValue(start);
      const expireDuringCall = () => clock.mockReturnValue(start + 120_000);
      mocks.sessionGovernance.claimOrRefreshNeuronFromAccount.mockImplementation(async () => {
        expireDuringCall();
        throw emptyAccount;
      });
      mocks.sessionGovernance.claimOrRefreshNeuron.mockImplementation(async () => {
        expireDuringCall();
        return 42n;
      });

      try {
        // One record in each pass, so each call starts before the expiry.
        const { unmount } = renderClaim();
        await waitFor(() =>
          expect(mocks.sessionGovernance.claimOrRefreshNeuron).toHaveBeenCalledTimes(1),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
        unmount();
        expect(mocks.clearPendingSessionStake).not.toHaveBeenCalled();

        clock.mockReturnValue(start);
        mocks.writePendingDeviceTopUp.mockClear();
        mocks.readAllPendingSessionStakes.mockReturnValue({});
        renderClaim();
        await waitFor(() =>
          expect(mocks.sessionGovernance.claimOrRefreshNeuron).toHaveBeenCalledTimes(2),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(mocks.writePendingDeviceTopUp).not.toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
    });

    it('keeps a record right after the ledger window, because the browser clock can be fast', async () => {
      mocks.authenticated = true;
      const justOver = 24n * 60n * 60n * 1_000_000_000n + 120_000_000_000n;
      mocks.readAllPendingSessionStakes.mockReturnValue({ '7': stake(now - justOver) });
      mocks.sessionGovernance.claimOrRefreshNeuronFromAccount.mockRejectedValue(emptyAccount);
      renderClaim();

      await waitFor(() =>
        expect(mocks.sessionGovernance.claimOrRefreshNeuronFromAccount).toHaveBeenCalledTimes(1),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.clearPendingSessionStake).not.toHaveBeenCalled();
    });

    it('leaves the records of another principal alone', async () => {
      mocks.authenticated = true;
      mocks.readAllPendingSessionStakes.mockReturnValue({
        '7': { ...stake(), principal: OTHER },
      });
      mocks.readAllPendingDeviceTopUps.mockReturnValue({
        key: {
          neuronId: '42',
          amount: '5',
          createdAt: '1',
          transferred: true,
          sessionPrincipal: OTHER,
        },
      });
      renderClaim();

      await waitFor(() => expect(mocks.readAllPendingDeviceTopUps).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.sessionGovernance.claimOrRefreshNeuronFromAccount).not.toHaveBeenCalled();
      expect(mocks.sessionGovernance.claimOrRefreshNeuron).not.toHaveBeenCalled();
      expect(mocks.clearPendingDeviceTopUp).not.toHaveBeenCalled();
    });
  });

  it('waits until enabled', async () => {
    mocks.readAllPendingDeviceStakes.mockReturnValue({ [DEVICE]: { memo: '7', amount: '25' } });
    const { rerender } = renderHook(({ enabled }) => useClaimPendingDeviceStakes(enabled), {
      initialProps: { enabled: false },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    });

    expect(mocks.readAllPendingDeviceStakes).not.toHaveBeenCalled();

    rerender({ enabled: true });

    await waitFor(() => expect(mocks.claimOrRefreshNeuronFromAccount).toHaveBeenCalled());
  });
});
