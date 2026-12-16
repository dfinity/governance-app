import type { ProposalInfo } from '@icp-sdk/canisters/nns';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { allProposalsQuery, proposalsRequest } from './governance';

const mocks = vi.hoisted(() => ({ listProposals: vi.fn() }));

vi.mock('@common/canisters', () => ({
  getNnsGovernanceCanister: async () => ({ listProposals: mocks.listProposals }),
}));

const page = (...ids: bigint[]) => ({ proposals: ids.map((id) => ({ id }) as ProposalInfo) });

const beforeProposals = () =>
  mocks.listProposals.mock.calls.map(([{ request }]) => request.beforeProposal);

describe('allProposalsQuery', () => {
  const request = proposalsRequest({ limit: 2 });

  beforeEach(() => {
    mocks.listProposals.mockReset();
  });

  it('loads pages until a page is not full, each after the last proposal of the one before', async () => {
    mocks.listProposals
      .mockResolvedValueOnce(page(9n, 8n))
      .mockResolvedValueOnce(page(7n, 6n))
      .mockResolvedValueOnce(page(5n));

    const proposals = await allProposalsQuery(request).updateFn();

    expect(proposals.map(({ id }) => id)).toEqual([9n, 8n, 7n, 6n, 5n]);
    expect(beforeProposals()).toEqual([undefined, 8n, 6n]);
    expect(mocks.listProposals.mock.calls.every(([{ certified }]) => certified)).toBe(true);
  });

  it('stops after an empty page', async () => {
    mocks.listProposals.mockResolvedValueOnce(page(9n, 8n)).mockResolvedValueOnce(page());

    const proposals = await allProposalsQuery(request).queryFn();

    expect(proposals.map(({ id }) => id)).toEqual([9n, 8n]);
    expect(mocks.listProposals).toHaveBeenCalledTimes(2);
    expect(mocks.listProposals.mock.calls.every(([{ certified }]) => !certified)).toBe(true);
  });
});
