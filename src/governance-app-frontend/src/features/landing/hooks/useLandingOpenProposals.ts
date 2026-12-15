import { useEffect } from 'react';

import { useGovernanceProposals } from '@hooks/governance';
import { useNonConstructiveProposalIds } from '@hooks/spamFilter';
import { allOpenProposalsRequest } from '@common/queries/governance';

/** The proposals that still take votes, newest first, without the proposals that the spam filter marks. */
export const useLandingOpenProposals = () => {
  const proposalsQuery = useGovernanceProposals(allOpenProposalsRequest());
  const nonConstructiveQuery = useNonConstructiveProposalIds();
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = proposalsQuery;
  // A page holds 100 proposals. Load all the pages, so that the count is the full count. After a
  // failed page, stop: the error lets the visitor try again.
  const hasPagesToLoad = Boolean(hasNextPage) && !isFetchNextPageError;

  useEffect(() => {
    if (hasPagesToLoad && !isFetchingNextPage) fetchNextPage();
  }, [hasPagesToLoad, isFetchingNextPage, fetchNextPage]);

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
    if (proposalsQuery.isError) proposalsQuery.refetch();
    if (isFilterMissing) nonConstructiveQuery.refetch();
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
