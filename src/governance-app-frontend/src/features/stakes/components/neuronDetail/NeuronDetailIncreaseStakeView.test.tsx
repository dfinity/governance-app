import '@/i18n/config';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockNeuron } from '@fixtures/neuron';

import { NeuronDetailIncreaseStakeView } from './NeuronDetailIncreaseStakeView';

const SESSION = 'session-principal';
const BELOW_MINIMUM = 'Add at least 2 ICP to this neuron.';

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  readPendingTopUp: vi.fn(),
  accountBalance: vi.fn(),
  getNeuron: vi.fn(),
  location: { href: '/neurons?view=increase-stake' },
}));

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ state: { location: mocks.location } }),
}));

vi.mock('../../hooks/useIncreaseStake', () => ({
  // Throws for a huge amount, as the real one does.
  topUpKey: ({ amount }: { amount: number }) => `key|${BigInt(Math.round(amount * 10 ** 8))}`,
  useIncreaseStake: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
}));
vi.mock('../../hooks/useClaimPendingDeviceStakes', () => ({
  useClaimPendingDeviceStakes: () => undefined,
}));
vi.mock('../../utils/pendingDeviceTopUp', () => ({
  readPendingDeviceTopUp: mocks.readPendingTopUp,
}));
vi.mock('@features/accounts/hooks/useAccountSelection', () => ({
  useAccountSelection: () => ({
    selectedAccountId: undefined,
    setSelectedAccountId: vi.fn(),
    resolvedAccountId: 'main',
    accountPickerEnabled: false,
  }),
}));
vi.mock('@hooks/governance', () => ({
  useNnsGovernance: () => ({ canister: { getNeuron: mocks.getNeuron } }),
  useGovernanceEconomics: () => ({
    data: { response: { neuronMinimumStake: 200_000_000n } },
  }),
}));
vi.mock('@hooks/icpLedger', () => ({
  useIcpLedger: () => ({ canister: { accountBalance: mocks.accountBalance } }),
  useIcpLedgerAccountBalance: () => ({ data: { response: 10n * 100_000_000n } }),
}));
vi.mock('@hooks/tickers', () => ({
  useIcpPrice: () => ({ icpPrice: undefined, formatFiat: () => '' }),
}));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: { getPrincipal: () => ({ toText: () => SESSION }) } }),
}));

const topUp = (controller: string, amount: string) => {
  render(
    <NeuronDetailIncreaseStakeView
      neuron={mockNeuron({ fullNeuron: { controller, accountIdentifier: 'neuron-account' } })}
      onSuccess={vi.fn()}
      onProcessingChange={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByTestId('increase-stake-amount-input'), {
    target: { value: amount },
  });
  fireEvent.click(screen.getByTestId('increase-stake-confirm-btn'));
};

describe('NeuronDetailIncreaseStakeView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readPendingTopUp.mockReturnValue(undefined);
    mocks.mutateAsync.mockResolvedValue({ alreadySent: false });
    mocks.accountBalance.mockResolvedValue(0n);
    mocks.location.href = '/neurons?view=increase-stake';
    mocks.getNeuron.mockResolvedValue(mockNeuron({ fullNeuron: { cachedNeuronStake: 0n } }));
  });

  it('adds less than 1 ICP to a neuron that the session controls', async () => {
    topUp(SESSION, '0.5');

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 0.5, sessionIsController: true }),
      ),
    );
    expect(screen.queryByText(BELOW_MINIMUM)).toBeNull();
  });

  it('asks for the network minimum stake for a neuron that the session does not control', async () => {
    topUp('aaaaa-aa', '1.5');

    expect(await screen.findByText(BELOW_MINIMUM)).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('adds the minimum stake to a neuron that the session does not control', async () => {
    topUp('aaaaa-aa', '2');

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 2, sessionIsController: false }),
      ),
    );
  });

  it('counts the ICP that already waits on the neuron account toward the minimum', async () => {
    mocks.accountBalance.mockResolvedValue(150_000_000n);
    topUp('aaaaa-aa', '0.5');

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 0.5, sessionIsController: false }),
      ),
    );
    expect(mocks.accountBalance).toHaveBeenCalledWith({
      accountIdentifier: 'neuron-account',
      certified: true,
    });
  });

  it('asks only for the rest of the minimum when some ICP already waits', async () => {
    mocks.accountBalance.mockResolvedValue(150_000_000n);
    topUp('aaaaa-aa', '0.4');

    expect(await screen.findByText('Add at least 0.5 ICP to this neuron.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('compares the balance with the fresh stake, not the loaded one', async () => {
    mocks.accountBalance.mockResolvedValue(150_000_000n);
    mocks.getNeuron.mockResolvedValue(
      mockNeuron({ fullNeuron: { cachedNeuronStake: 150_000_000n } }),
    );
    topUp('aaaaa-aa', '0.5');

    expect(await screen.findByText(BELOW_MINIMUM)).toBeTruthy();
    expect(mocks.getNeuron).toHaveBeenCalledWith({ neuronId: 1n, certified: true });
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('reads the neuron account balance before the stake', async () => {
    const order: string[] = [];
    mocks.accountBalance.mockImplementation(async () => {
      order.push('balance');
      return 0n;
    });
    mocks.getNeuron.mockImplementation(async () => {
      order.push('stake');
      return mockNeuron({ fullNeuron: { cachedNeuronStake: 0n } });
    });
    topUp('aaaaa-aa', '2');

    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(1));
    expect(order).toEqual(['balance', 'stake']);
  });

  it('locks the form and the view while it reads the balance', async () => {
    let answer!: (balance: bigint) => void;
    mocks.accountBalance.mockReturnValue(
      new Promise<bigint>((resolve) => {
        answer = resolve;
      }),
    );
    const onProcessingChange = vi.fn();
    render(
      <NeuronDetailIncreaseStakeView
        neuron={mockNeuron({
          fullNeuron: { controller: 'aaaaa-aa', accountIdentifier: 'neuron-account' },
        })}
        onSuccess={vi.fn()}
        onProcessingChange={onProcessingChange}
      />,
    );
    fireEvent.change(screen.getByTestId('increase-stake-amount-input'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByTestId('increase-stake-confirm-btn'));

    await waitFor(() => expect(onProcessingChange).toHaveBeenCalledWith(true));
    expect(screen.getByTestId('increase-stake-confirm-btn').hasAttribute('disabled')).toBe(true);
    answer(0n);
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(1));
  });

  it('sends nothing when the view unmounts during the balance check', async () => {
    let answer!: (balance: bigint) => void;
    mocks.accountBalance.mockReturnValue(
      new Promise<bigint>((resolve) => {
        answer = resolve;
      }),
    );
    const { unmount } = render(
      <NeuronDetailIncreaseStakeView
        neuron={mockNeuron({
          fullNeuron: { controller: 'aaaaa-aa', accountIdentifier: 'neuron-account' },
        })}
        onSuccess={vi.fn()}
        onProcessingChange={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId('increase-stake-amount-input'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByTestId('increase-stake-confirm-btn'));
    await waitFor(() => expect(mocks.accountBalance).toHaveBeenCalled());

    unmount();
    answer(0n);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('sends nothing when the user leaves during the balance check', async () => {
    let answer!: (balance: bigint) => void;
    mocks.accountBalance.mockReturnValue(
      new Promise<bigint>((resolve) => {
        answer = resolve;
      }),
    );
    topUp('aaaaa-aa', '2');
    await waitFor(() => expect(mocks.accountBalance).toHaveBeenCalled());

    mocks.location.href = '/neurons';
    answer(0n);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('retries a saved top-up when the balance no longer covers it', async () => {
    const pending = { neuronId: '1', amount: '11', createdAt: '5', transferred: true };
    mocks.readPendingTopUp.mockImplementation((key: string) =>
      key === 'key|1100000000' ? pending : undefined,
    );
    topUp(SESSION, '11');

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 11, pendingTopUp: pending }),
      ),
    );
  });

  it('reports an insufficient balance for a new top-up above the balance', async () => {
    topUp(SESSION, '11');

    expect(await screen.findByText('Insufficient balance.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('reports an insufficient balance for a huge amount to a neuron that the session does not control', async () => {
    topUp('aaaaa-aa', '1e301');

    expect(await screen.findByText('Insufficient balance.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });
});
