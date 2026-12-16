import '@/i18n/config';

import type { ProposalInfo } from '@icp-sdk/canisters/nns';
import { ProposalStatus, Topic } from '@icp-sdk/canisters/nns';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';

import { QUERY_KEYS } from '@utils/query';

import { LandingProposals } from './LandingProposals';

const mocks = vi.hoisted(() => ({
  proposals: [] as ProposalInfo[],
  nextPage: [] as ProposalInfo[],
  hasNextPage: false,
  isFetching: false,
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(),
  isPending: false,
  isError: false,
  nonConstructive: { abusive: [] as bigint[], non_actionable: [] as bigint[] },
  isFilterError: false,
  analyticsEvent: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    params,
    onClick,
    className,
  }: {
    children: ReactNode;
    params: { id: bigint };
    onClick: () => void;
    className: string;
  }) => (
    <a
      href={`/voting/proposals/${params.id}`}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
    >
      {children}
    </a>
  ),
}));

vi.mock('@hooks/governance', () => ({
  useGovernanceProposals: () => ({
    data: {
      pages: [mocks.proposals, mocks.nextPage].map((proposals) => ({ response: { proposals } })),
    },
    hasNextPage: mocks.hasNextPage,
    isFetchNextPageError: mocks.isFetchNextPageError,
    fetchNextPage: mocks.fetchNextPage,
    isPending: mocks.isPending,
    isError: mocks.isError,
    isFetching: mocks.isFetching,
  }),
}));

vi.mock('@hooks/spamFilter', () => ({
  useNonConstructiveProposalIds: () => ({
    data: mocks.isFilterError ? undefined : { response: mocks.nonConstructive },
    isPending: false,
    isError: mocks.isFilterError,
    isFetching: false,
  }),
}));

vi.mock('@features/analytics/service', () => ({ analytics: { event: mocks.analyticsEvent } }));

const NOW_SECONDS = 1_765_000_000n;

const proposal = (id: bigint, topic: Topic, status = ProposalStatus.Open): ProposalInfo =>
  ({
    id,
    topic,
    proposer: 27n,
    status,
    proposalTimestampSeconds: NOW_SECONDS - 3_600n,
    deadlineTimestampSeconds: NOW_SECONDS + 3_600n,
    latestTally: { yes: 10n, no: 1n, total: 100n, timestampSeconds: NOW_SECONDS },
    proposal: { title: `Proposal ${id}` },
  }) as unknown as ProposalInfo;

const queryClient = new QueryClient();
const refetchQueries = vi.spyOn(queryClient, 'refetchQueries').mockResolvedValue();

const section = () => <LandingProposals stats={<p>stats</p>} />;
const renderSection = () =>
  render(section(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

/** The first part of each key that Retry refetches. */
const refetchedKeys = () =>
  refetchQueries.mock.calls.map(([filters]) => (filters?.queryKey as unknown[])[0]);

const topicHeadings = () =>
  screen.getAllByRole('heading', { level: 3 }).map(({ textContent }) => textContent);

describe('LandingProposals', () => {
  beforeEach(() => {
    mocks.proposals = [];
    mocks.nextPage = [];
    mocks.hasNextPage = false;
    mocks.isFetching = false;
    mocks.isFetchNextPageError = false;
    mocks.fetchNextPage.mockClear();
    mocks.isPending = false;
    mocks.isError = false;
    mocks.nonConstructive = { abusive: [], non_actionable: [] };
    mocks.isFilterError = false;
    refetchQueries.mockClear();
    mocks.analyticsEvent.mockClear();
  });

  it('groups 6 or more proposals by topic, in the order of the newest proposal', () => {
    mocks.proposals = [
      proposal(16n, Topic.SubnetManagement),
      proposal(15n, Topic.Governance),
      proposal(14n, Topic.SubnetManagement),
      proposal(13n, Topic.SubnetManagement),
      proposal(12n, Topic.Governance),
      proposal(11n, Topic.ExchangeRate),
    ];

    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '6 proposals are open for voting',
    );
    expect(topicHeadings()).toEqual(['Subnet Management', 'Governance', 'Exchange Rate']);
    expect(screen.getAllByText(/^\d+ proposals?$/).map(({ textContent }) => textContent)).toEqual([
      '3 proposals',
      '2 proposals',
      '1 proposal',
    ]);
  });

  it('shows fewer than 6 proposals as rows, each with its topic and no count', () => {
    mocks.proposals = [proposal(12n, Topic.Governance), proposal(11n, Topic.Governance)];

    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '2 proposals are open for voting',
    );
    expect(topicHeadings()).toEqual(['Governance', 'Governance']);
    expect(screen.queryByText(/^\d+ proposals?$/)).toBeNull();
  });

  it('hides the proposals that the spam filter marks', () => {
    mocks.proposals = [
      proposal(13n, Topic.Governance),
      proposal(12n, Topic.Governance),
      proposal(11n, Topic.Governance),
    ];
    mocks.nonConstructive = { abusive: [13n], non_actionable: [11n] };

    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '1 proposal is open for voting',
    );
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/voting/proposals/12',
    ]);
  });

  it('shows an error, not the proposals, when the spam filter fails, and retries the filter', () => {
    mocks.proposals = [proposal(12n, Topic.Governance)];
    mocks.isFilterError = true;

    renderSection();

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('alert').textContent).toContain('The proposals did not load.');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(refetchedKeys()).toEqual([QUERY_KEYS.SPAM_FILTER.NON_CONSTRUCTIVE_PROPOSAL_IDS]);
  });

  it('retries the proposals after they fail', () => {
    mocks.isError = true;

    renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(refetchedKeys()).toEqual([QUERY_KEYS.NNS_GOVERNANCE.PROPOSALS]);
  });

  it('shows the outcome of a proposal that a majority decided before its deadline', () => {
    mocks.proposals = [
      proposal(12n, Topic.Governance, ProposalStatus.Executed),
      proposal(11n, Topic.Governance, ProposalStatus.Rejected),
    ];

    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '2 proposals are open for voting',
    );
    expect(screen.getByText('Adopted')).toBeTruthy();
    expect(screen.getByText('Rejected')).toBeTruthy();
  });

  it('loads every page before it counts the proposals of all pages', () => {
    mocks.proposals = [proposal(12n, Topic.Governance)];
    mocks.hasNextPage = true;

    const { rerender } = renderSection();

    expect(mocks.fetchNextPage).toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Proposals open for voting');

    mocks.nextPage = [proposal(11n, Topic.Governance)];
    mocks.hasNextPage = false;
    rerender(section());

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '2 proposals are open for voting',
    );
  });

  it('loads the next page when a refetch ends', () => {
    mocks.proposals = [proposal(12n, Topic.Governance)];
    mocks.hasNextPage = true;
    mocks.isFetching = true;

    const { rerender } = renderSection();

    expect(mocks.fetchNextPage).not.toHaveBeenCalled();

    mocks.isFetching = false;
    rerender(section());

    expect(mocks.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('stops loading pages after a page fails', () => {
    mocks.proposals = [proposal(12n, Topic.Governance)];
    mocks.hasNextPage = true;
    mocks.isFetchNextPageError = true;

    renderSection();

    expect(mocks.fetchNextPage).not.toHaveBeenCalled();
  });

  it('opens the proposal page and tracks the click', () => {
    mocks.proposals = [proposal(12n, Topic.Governance)];

    renderSection();
    fireEvent.click(screen.getByRole('link', { name: /Proposal 12/ }));

    expect(mocks.analyticsEvent).toHaveBeenCalledWith(AnalyticsEvent.LandingProposalOpen, {
      section: 'open',
    });
  });

  it('says that no proposal is open, without the rule', () => {
    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'No proposal is open for voting',
    );
    expect(screen.queryByText(/3% or more of all voting power/)).toBeNull();
  });

  it('shows no count while the proposals load', () => {
    mocks.isPending = true;

    renderSection();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Proposals open for voting');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('status')).toBeTruthy();
  });
});
