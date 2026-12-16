import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useGovernanceProposals } from '@hooks/governance';
import { useNonConstructiveProposalIds } from '@hooks/spamFilter';
import { QUERY_KEYS } from '@utils/query';
import { refetchCertifiedQuery } from '@common/queries/certified';
import { allOpenProposalsRequest, governanceProposalsQuery } from '@common/queries/governance';

const REQUEST = allOpenProposalsRequest();

/** The proposals that still take votes, newest first, without the proposals that the spam filter marks. */
export const useLandingOpenProposals = () => {
  const queryClient = useQueryClient();
  const proposalsQuery = useGovernanceProposals(REQUEST);
  const nonConstructiveQuery = useNonConstructiveProposalIds();
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = proposalsQuery;
  // A page holds 100 proposals. Load all the pages, so that the count is the full count. After a
  // failed page, stop: the error lets the visitor try again.
  const hasPagesToLoad = Boolean(hasNextPage) && !isFetchNextPageError;

  // Wait for each fetch to end, also a refetch: a next page call during a refetch does nothing.
  useEffect(() => {
    if (hasPagesToLoad && !isFetching) fetchNextPage();
  }, [hasPagesToLoad, isFetching, fetchNextPage]);

  const nonConstructive = nonConstructiveQuery.data?.response;
  const hiddenIds = new Set(
    [...(nonConstructive?.abusive ?? []), ...(nonConstructive?.non_actionable ?? [])].map(String),
  );
  const proposals = (proposalsQuery.data?.pages ?? [])
    .flatMap(({ response }) => response.proposals)
    .filter(({ id }) => !hiddenIds.has(String(id)));

  // The page is public, so a marked proposal must never show. Without the list of the spam filter,
  // the section shows an error, not the proposals.
  const isFilterMissing = nonConstructiveQuery.isError && !nonConstructive;
  const isError = proposalsQuery.isError || isFilterMissing;

  const retry = () => {
    if (proposalsQuery.isError) {
      // The visitor has no session, as in the route loader.
      const { queryKey } = governanceProposalsQuery({ request: REQUEST, principal: undefined });
      refetchCertifiedQuery(queryClient, queryKey);
    }
    if (isFilterMissing) {
      refetchCertifiedQuery(queryClient, [QUERY_KEYS.SPAM_FILTER.NON_CONSTRUCTIVE_PROPOSAL_IDS]);
    }
  };

  return {
    proposals,
    // The list waits for the spam filter and for all the pages, so that the count does not change.
    isLoading:
      !isError && (proposalsQuery.isPending || nonConstructiveQuery.isPending || hasPagesToLoad),
    isError,
    isRetrying: isError && (proposalsQuery.isFetching || nonConstructiveQuery.isFetching),
    retry,
  };
};
