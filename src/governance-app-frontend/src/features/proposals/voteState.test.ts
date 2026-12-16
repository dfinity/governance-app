import { ProposalInfo, ProposalStatus } from '@icp-sdk/canisters/nns';
import { describe, expect, it } from 'vitest';

import { getProposalVoteState } from './voteState';

describe('getProposalVoteState', () => {
  const withTally = (yes: bigint, no: bigint, total = 1_000_000n, status = ProposalStatus.Open) =>
    ({ status, latestTally: { yes, no, total, timestampSeconds: 0n } }) as ProposalInfo;

  it.each([ProposalStatus.Accepted, ProposalStatus.Executed, ProposalStatus.Failed])(
    'shows a decided Yes as adopted (status %s)',
    (status) => {
      expect(getProposalVoteState(withTally(510_000n, 2_000n, 1_000_000n, status))).toEqual({
        kind: 'adopted',
        yesShare: 0.51,
        noShare: 0.002,
        missingYesShare: 0,
      });
    },
  );

  it('shows a decided No as rejected', () => {
    expect(
      getProposalVoteState(withTally(2_000n, 510_000n, 1_000_000n, ProposalStatus.Rejected)).kind,
    ).toBe('rejected');
  });

  it('needs more Yes below the 3% quorum', () => {
    expect(getProposalVoteState(withTally(29_500n, 1_600n))).toEqual({
      kind: 'needsYes',
      yesShare: 0.0295,
      noShare: 0.0016,
      missingYesShare: 0.0005,
    });
  });

  it('rounds Yes down and the missing share up just below the quorum', () => {
    const state = getProposalVoteState(withTally(29_976n, 0n));

    expect(state.kind).toBe('needsYes');
    expect(state.yesShare).toBe(0.0299);
    expect(state.missingYesShare).toBe(0.0001);
  });

  it('passes at exactly 3%', () => {
    expect(getProposalVoteState(withTally(30_000n, 1_000n)).kind).toBe('passing');
  });

  it('fails when No has as many votes as Yes', () => {
    expect(getProposalVoteState(withTally(40_000n, 40_000n)).kind).toBe('failing');
  });

  it('needs the full quorum with no votes and no tally', () => {
    expect(getProposalVoteState(withTally(0n, 0n))).toMatchObject({
      kind: 'needsYes',
      missingYesShare: 0.03,
    });
    expect(getProposalVoteState({} as ProposalInfo)).toMatchObject({
      kind: 'needsYes',
      missingYesShare: 0.03,
    });
  });
});
