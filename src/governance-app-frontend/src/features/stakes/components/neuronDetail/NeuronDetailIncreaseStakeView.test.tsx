import '@/i18n/config';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockNeuron } from '@fixtures/neuron';

import { NeuronDetailIncreaseStakeView } from './NeuronDetailIncreaseStakeView';

const SESSION = 'session-principal';
const BELOW_MINIMUM = 'Add at least 2 ICP to this neuron.';

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('../../hooks/useIncreaseStake', () => ({
  useIncreaseStake: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
}));
vi.mock('../../hooks/useClaimPendingDeviceStakes', () => ({
  useClaimPendingDeviceStakes: () => undefined,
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
  useGovernanceEconomics: () => ({
    data: { response: { neuronMinimumStake: 200_000_000n } },
  }),
}));
vi.mock('@hooks/icpLedger', () => ({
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
    mocks.mutateAsync.mockResolvedValue(undefined);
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

  it('reports an insufficient balance for a huge amount to a neuron that the session does not control', async () => {
    topUp('aaaaa-aa', '1e301');

    expect(await screen.findByText('Insufficient balance.')).toBeTruthy();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });
});
