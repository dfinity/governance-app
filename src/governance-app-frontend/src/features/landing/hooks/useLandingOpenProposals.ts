import { useQueryClient } from '@tanstack/react-query';

import { useNnsGovernance } from '@hooks/governance';
import { useNonConstructiveProposalIds } from '@hooks/spamFilter';
import { useQueryThenUpdateCall } from '@hooks/useQueryThenUpdateCall';
import { QUERY_KEYS } from '@utils/query';
import { refetchCertifiedQuery } from '@common/queries/certified';
import { allOpenProposalsRequest, allProposalsQuery } from '@common/queries/governance';

const PROPOSALS_QUERY = allProposalsQuery(allOpenProposalsRequest());

/** The proposals that still take votes, newest first, without the proposals that the spam filter marks. */
export const useLandingOpenProposals = () => {
  const queryClient = useQueryClient();
  const { ready } = useNnsGovernance();
  const proposalsQuery = useQueryThenUpdateCall({
    ...PROPOSALS_QUERY,
    options: { enabled: ready },
  });
  const nonConstructiveQuery = useNonConstructiveProposalIds();

  const nonConstructive = nonConstructiveQuery.data?.response;
  const hiddenIds = new Set(
    [...(nonConstructive?.abusive ?? []), ...(nonConstructive?.non_actionable ?? [])].map(String),
  );
  const proposals = (proposalsQuery.data?.response ?? []).filter(
    ({ id }) => !hiddenIds.has(String(id)),
  );

  // The page is public, so a marked proposal must never show. Without the list of the spam filter,
  // the section shows an error, not the proposals.
  const isFilterMissing = nonConstructiveQuery.isError && !nonConstructive;
  const isError = proposalsQuery.isError || isFilterMissing;

  const retry = () => {
    if (proposalsQuery.isError) refetchCertifiedQuery(queryClient, PROPOSALS_QUERY.queryKey);
    if (isFilterMissing) {
      refetchCertifiedQuery(queryClient, [QUERY_KEYS.SPAM_FILTER.NON_CONSTRUCTIVE_PROPOSAL_IDS]);
    }
  };

  return {
    proposals,
    // The list waits for the spam filter, so that a marked proposal never shows.
    isLoading: !isError && (proposalsQuery.isPending || nonConstructiveQuery.isPending),
    isError,
    isRetrying: isError && (proposalsQuery.isFetching || nonConstructiveQuery.isFetching),
    retry,
  };
};
