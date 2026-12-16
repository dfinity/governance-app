import type {
  GovernanceCachedMetrics,
  ListProposalsRequest,
  ListProposalsResponse,
  NeuronId,
  NeuronInfo,
  ProposalInfo,
} from '@icp-sdk/canisters/nns';
import { ProposalRewardStatus } from '@icp-sdk/canisters/nns';

import { PAGINATION_LIMIT_PROPOSALS } from '@constants/extra';
import { isNonEmptyNeuron } from '@utils/neuron';
import { QUERY_KEYS } from '@utils/query';
import { getNnsGovernanceCanister } from '@common/canisters';
import { CertifiedData } from '@common/typings/queries';

import { CertifiedQuery } from './certified';

/**
 * Query descriptors shared by the `use*` hooks and the route loaders. Keeping
 * the key and the fetcher together is what lets a loader warm exactly the entry
 * the component will later read.
 */

export type NeuronsRequest = {
  neuronIds?: NeuronId[];
  includeEmptyNeurons?: boolean;
  includePublicNeurons?: boolean;
  neuronSubaccounts?: { subaccount: Uint8Array }[];
};

const DEFAULT_NEURONS_REQUEST: NeuronsRequest = {
  neuronIds: undefined,
  includeEmptyNeurons: false,
  includePublicNeurons: true,
  neuronSubaccounts: undefined,
};

export const neuronsRequest = (overrides?: NeuronsRequest): NeuronsRequest => ({
  ...DEFAULT_NEURONS_REQUEST,
  ...overrides,
});

const sortByCreatedDesc = (
  a: { createdTimestampSeconds: bigint },
  b: { createdTimestampSeconds: bigint },
) => Number(b.createdTimestampSeconds - a.createdTimestampSeconds);

const listNeurons = async (request: NeuronsRequest, certified: boolean) => {
  const canister = await getNnsGovernanceCanister();
  const neurons = await canister.listNeurons({ ...request, certified });

  return neurons.filter(isNonEmptyNeuron).toSorted(sortByCreatedDesc);
};

export const governanceNeuronsQuery = ({
  request,
  principal,
}: {
  request: NeuronsRequest;
  principal: string | undefined;
}): CertifiedQuery<NeuronInfo[]> => ({
  queryKey: [QUERY_KEYS.NNS_GOVERNANCE.NEURONS, request, principal],
  queryFn: () => listNeurons(request, false),
  updateFn: () => listNeurons(request, true),
});

export const governanceMetricsQuery = (): CertifiedQuery<GovernanceCachedMetrics> => ({
  queryKey: [QUERY_KEYS.NNS_GOVERNANCE.METRICS],
  queryFn: async () => (await getNnsGovernanceCanister()).getMetrics({ certified: false }),
  updateFn: async () => (await getNnsGovernanceCanister()).getMetrics({ certified: true }),
});

export const DEFAULT_PROPOSALS_REQUEST: ListProposalsRequest = {
  beforeProposal: undefined,
  limit: PAGINATION_LIMIT_PROPOSALS,
  excludeTopic: [],
  includeRewardStatus: [],
  includeStatus: [],
  includeAllManageNeuronProposals: false,
  // (e.g. IC0504: Canister payload size cannot be larger than 3145728.)
  omitLargeFields: true,
  returnSelfDescribingAction: true,
};

export const proposalsRequest = (
  overrides?: Partial<ListProposalsRequest>,
): ListProposalsRequest => ({ ...DEFAULT_PROPOSALS_REQUEST, ...overrides });

// The governance canister returns 100 proposals at most for each call.
const MAX_PROPOSALS_LIMIT = 100;

/**
 * Every proposal that still takes votes. A majority can decide a proposal before its deadline, and
 * neurons can still vote on it until the deadline.
 */
export const allOpenProposalsRequest = (): ListProposalsRequest =>
  proposalsRequest({
    includeRewardStatus: [ProposalRewardStatus.AcceptVotes],
    limit: MAX_PROPOSALS_LIMIT,
  });

const listProposals = async (
  request: ListProposalsRequest,
  beforeProposal: bigint | undefined,
  certified: boolean,
) => {
  const canister = await getNnsGovernanceCanister();

  return canister.listProposals({ request: { ...request, beforeProposal }, certified });
};

export const governanceProposalsQuery = ({
  request,
  principal,
}: {
  request: ListProposalsRequest;
  principal: string | undefined;
}): CertifiedQuery<ListProposalsResponse, { pageParam: ProposalsPageParam }> => ({
  queryKey: [QUERY_KEYS.NNS_GOVERNANCE.PROPOSALS, request, principal],
  queryFn: ({ pageParam }) => listProposals(request, pageParam, false),
  updateFn: ({ pageParam }) => listProposals(request, pageParam, true),
});

export type ProposalsPageParam = bigint | undefined;

/**
 * Every proposal of the request in one result: the calls go on, page by page, until a page is not
 * full. One read collects all its pages, so the list and its end always come from the same read.
 */
const listAllProposals = async (
  request: ListProposalsRequest,
  certified: boolean,
): Promise<ProposalInfo[]> => {
  const proposals: ProposalInfo[] = [];
  let beforeProposal: bigint | undefined;
  for (;;) {
    const page = (await listProposals(request, beforeProposal, certified)).proposals;
    proposals.push(...page);
    beforeProposal = page.at(-1)?.id;
    if (page.length < request.limit || beforeProposal === undefined) return proposals;
  }
};

export const allProposalsQuery = (
  request: ListProposalsRequest,
): CertifiedQuery<ProposalInfo[]> => ({
  queryKey: [QUERY_KEYS.NNS_GOVERNANCE.ALL_PROPOSALS, request],
  queryFn: () => listAllProposals(request, false),
  updateFn: () => listAllProposals(request, true),
});

export const PROPOSALS_INITIAL_PAGE_PARAM: ProposalsPageParam = undefined;

/** A short page means the canister has nothing left to hand back. */
export const proposalsNextPageParam =
  (request: ListProposalsRequest) =>
  (lastPage: CertifiedData<ListProposalsResponse>): ProposalsPageParam =>
    lastPage.response.proposals.length === request.limit
      ? lastPage.response.proposals.at(-1)?.id
      : undefined;
