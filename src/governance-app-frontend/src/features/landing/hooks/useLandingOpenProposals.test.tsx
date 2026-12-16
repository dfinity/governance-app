import type { ProposalInfo } from '@icp-sdk/canisters/nns';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useLandingOpenProposals } from './useLandingOpenProposals';

const mocks = vi.hoisted(() => ({
  fastRead: vi.fn(),
  certifiedRead: vi.fn(),
}));

vi.mock('@hooks/governance', () => ({ useNnsGovernance: () => ({ ready: true }) }));

vi.mock('@common/queries/governance', () => ({
  allOpenProposalsRequest: () => ({}),
  allProposalsQuery: () => ({
    queryKey: ['proposals'],
    queryFn: async () => [{ id: 12n } as ProposalInfo],
    updateFn: async () => [{ id: 12n } as ProposalInfo],
  }),
}));

vi.mock('@hooks/spamFilter/useSpamFilterCanister', () => ({
  useSpamFilterCanister: () => ({
    ready: true,
    canister: {
      service: { get_non_constructive_proposal_ids: mocks.fastRead },
      certifiedService: { get_non_constructive_proposal_ids: mocks.certifiedRead },
    },
  }),
}));

const NO_MARKED_PROPOSALS = { abusive: [], non_actionable: [] };

const renderLandingHook = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useLandingOpenProposals(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
};

describe('useLandingOpenProposals', () => {
  beforeEach(() => {
    mocks.fastRead.mockReset();
    mocks.certifiedRead.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('shows the proposals after a retry when only the certified spam-filter read recovers', async () => {
    mocks.fastRead.mockRejectedValue(new Error('fast read failed'));
    mocks.certifiedRead
      .mockRejectedValueOnce(new Error('certified read failed'))
      .mockResolvedValue(NO_MARKED_PROPOSALS);

    const { result } = renderLandingHook();

    await waitFor(() => expect(result.current.isError).toBe(true));

    act(() => result.current.retry());

    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(result.current.proposals.map(({ id }) => id)).toEqual([12n]);
    expect(mocks.fastRead).toHaveBeenCalledTimes(2);
    expect(mocks.certifiedRead).toHaveBeenCalledTimes(2);
  });
});
