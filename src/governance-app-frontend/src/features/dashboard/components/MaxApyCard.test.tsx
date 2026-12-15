import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MaxApyCard } from './MaxApyCard';

// The real Radix tooltip, so the tests cover when the explanation shows.
vi.unmock('@components/Tooltip');

// Radix positions the tooltip with ResizeObserver, which jsdom does not have.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const mocks = vi.hoisted(() => ({ maturityModulation: vi.fn() }));

vi.mock('@hooks/governance', () => ({
  useGovernanceMaturityModulation: mocks.maturityModulation,
}));
vi.mock('@hooks/useStakingRewards', () => ({
  useStakingRewards: () => ({ loading: true }),
}));

const mockModulation = (currentValuePermyriad: number | undefined, isLoading = false) =>
  mocks.maturityModulation.mockReturnValue({
    data: isLoading
      ? undefined
      : {
          certified: false,
          response: { currentValuePermyriad, updatedAtTimestampSeconds: 1_793_404_800n },
        },
    isLoading,
  });

describe('MaxApyCard', () => {
  beforeEach(() => {
    mocks.maturityModulation.mockReset();
  });

  it('shows the current maturity modulation with an example in the label', () => {
    mockModulation(-195);
    render(<MaxApyCard />);

    const line = screen.getByTestId('max-apy-maturity-modulation');
    expect(line.textContent).toContain('Maturity modulation −1.95%');
    expect(line.textContent).toContain('Today, 100 maturity converts to 98.05 ICP.');
  });

  it('opens the example tooltip on tap', async () => {
    mockModulation(-872);
    const user = userEvent.setup();
    render(<MaxApyCard />);

    expect(screen.queryByRole('tooltip')).toBeNull();

    await user.pointer({
      keys: '[TouchA]',
      target: screen.getByTestId('max-apy-maturity-modulation'),
    });

    expect((await screen.findByRole('tooltip')).textContent).toContain(
      'Today, 100 maturity converts to 91.28 ICP.',
    );
  });

  it('shows a plus sign for a positive modulation', () => {
    mockModulation(150);
    render(<MaxApyCard />);

    expect(screen.getByTestId('max-apy-maturity-modulation').textContent).toContain(
      'Maturity modulation +1.50%',
    );
  });

  it('hides the line when the modulation is unknown', () => {
    mockModulation(undefined);
    render(<MaxApyCard />);

    expect(screen.queryByTestId('max-apy-maturity-modulation')).toBeNull();
  });

  it('hides the line while the modulation loads', () => {
    mockModulation(undefined, true);
    render(<MaxApyCard />);

    expect(screen.queryByTestId('max-apy-maturity-modulation')).toBeNull();
  });
});
