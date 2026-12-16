import { ProposalInfo, ProposalStatus } from '@icp-sdk/canisters/nns';

import { QUORUM_SHARE } from './tallyHistory';

export type ProposalVoteState = {
  kind: 'adopted' | 'rejected' | 'passing' | 'failing' | 'needsYes';
  /** The shares of the total voting power. Yes rounds down to 0.01%. */
  yesShare: number;
  noShare: number;
  /** The Yes share that the proposal still needs for the quorum, rounded up to 0.01%. */
  missingYesShare: number;
};

const BASIS_POINTS = 10_000n;
const QUORUM_BASIS_POINTS = BigInt(Math.round(QUORUM_SHARE * 10_000));

/**
 * The result of a decided vote, or the result of an open vote if it ended now. The rounding makes
 * sure that a proposal below the quorum never shows that it needs "0.00%" more Yes.
 */
export const getProposalVoteState = ({ latestTally, status }: ProposalInfo): ProposalVoteState => {
  const yes = latestTally?.yes ?? 0n;
  const no = latestTally?.no ?? 0n;
  const total = latestTally?.total ?? 0n;

  const yesShare = total > 0n ? Number((yes * BASIS_POINTS) / total) / 10_000 : 0;
  const noShare = total > 0n ? Number(no) / Number(total) : 0;
  const state = { yesShare, noShare, missingYesShare: 0 };

  // A proposal that failed to execute was adopted by the vote.
  if (
    status === ProposalStatus.Accepted ||
    status === ProposalStatus.Executed ||
    status === ProposalStatus.Failed
  )
    return { ...state, kind: 'adopted' };
  if (status === ProposalStatus.Rejected) return { ...state, kind: 'rejected' };

  if (no > 0n && no >= yes) return { ...state, kind: 'failing' };

  // The missing Yes votes, in basis points of the total.
  const missing = total > 0n ? QUORUM_BASIS_POINTS * total - yes * BASIS_POINTS : 1n;
  if (missing <= 0n) return { ...state, kind: 'passing' };

  const missingBasisPoints = total > 0n ? (missing + total - 1n) / total : QUORUM_BASIS_POINTS;
  return { ...state, kind: 'needsYes', missingYesShare: Number(missingBasisPoints) / 10_000 };
};
