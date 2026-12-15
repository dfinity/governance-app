import { useEffect } from 'react';

import { useGovernanceProposals } from '@hooks/governance';
import { useNonConstructiveProposalIds } from '@hooks/spamFilter';
import { allOpenProposalsRequest } from '@common/queries/governance';

/** The open proposals, newest first, without the proposals that the spam filter marks. */
export const useLandingOpenProposals = () => {
  const proposalsQuery = useGovernanceProposals(allOpenProposalsRequest());
  const nonConstructiveQuery = useNonConstructiveProposalIds();
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = proposalsQuery;
  // A page holds 100 proposals. Load all the pages, so that the count is the full count. After a
  // failed page, stop: a reload starts again.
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

  return {
    proposals,
    // The list waits for the spam filter, so that a marked proposal never shows, and for all the
    // pages, so that the count does not change. If the filter fails, the list shows all proposals.
    isLoading: proposalsQuery.isPending || nonConstructiveQuery.isPending || hasPagesToLoad,
    isError: proposalsQuery.isError,
  };
};
