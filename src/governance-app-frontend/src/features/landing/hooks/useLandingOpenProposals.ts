import { useGovernanceProposals } from '@hooks/governance';
import { useNonConstructiveProposalIds } from '@hooks/spamFilter';
import { allOpenProposalsRequest } from '@common/queries/governance';

/** The open proposals, newest first, without the proposals that the spam filter marks. */
export const useLandingOpenProposals = () => {
  const proposalsQuery = useGovernanceProposals(allOpenProposalsRequest());
  const nonConstructiveQuery = useNonConstructiveProposalIds();

  const nonConstructive = nonConstructiveQuery.data?.response;
  const hiddenIds = new Set(
    [...(nonConstructive?.abusive ?? []), ...(nonConstructive?.non_actionable ?? [])].map(String),
  );
  const proposals = (proposalsQuery.data?.pages?.[0]?.response.proposals ?? []).filter(
    ({ id }) => !hiddenIds.has(String(id)),
  );

  return {
    proposals,
    // The list waits for the spam filter, so that a marked proposal never shows. If the filter
    // fails, the list shows all proposals.
    isLoading: proposalsQuery.isPending || nonConstructiveQuery.isPending,
    isError: proposalsQuery.isError,
  };
};
