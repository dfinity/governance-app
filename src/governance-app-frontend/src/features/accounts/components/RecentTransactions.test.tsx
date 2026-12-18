import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TransactionType } from '@features/account/types';

import { type AccountTransaction } from '../types';
import { RecentTransactions } from './RecentTransactions';

const mocks = vi.hoisted(() => ({ data: [] as AccountTransaction[] }));

vi.mock('../hooks/useRecentTransactions', () => ({
  useRecentTransactions: () => ({ data: mocks.data, isLoading: false }),
}));

const ATTACKER = '2e59bd2619a2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaac669d93aa05';

const tx = (overrides: Partial<AccountTransaction>): AccountTransaction => ({
  id: 1n,
  type: TransactionType.RECEIVE,
  amountE8s: 100_000n,
  timestamp: 1_797_000_000,
  accountId: 'bonus',
  accountName: 'Bonus',
  counterparty: null,
  suspicious: false,
  ...overrides,
});

describe('RecentTransactions', () => {
  it('names the user account as the receiver and the counterparty as the sender', () => {
    mocks.data = [tx({ counterparty: ATTACKER, counterpartyName: 'Kraken' })];

    render(<RecentTransactions />);

    expect(screen.getByText('in Bonus')).toBeTruthy();
    expect(screen.getByText('Kraken')).toBeTruthy();
  });

  it('hides the sender of a suspicious receive', () => {
    mocks.data = [tx({ counterparty: ATTACKER, suspicious: true })];

    const { container } = render(<RecentTransactions />);

    expect(screen.getByText('Unrecognized sender')).toBeTruthy();
    expect(container.textContent).not.toContain('2e59bd');
    expect(container.textContent).not.toContain('93aa05');
  });
});
