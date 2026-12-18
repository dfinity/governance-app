import { ProposalInfo } from '@icp-sdk/canisters/nns';
import { nonNullish, secondsToDuration } from '@dfinity/utils';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';
import { MAJORITY_SHARE, QUORUM_SHARE } from '@features/proposals/tallyHistory';
import { getProposalTimeLeftInSeconds } from '@features/proposals/utils';
import { getProposalVoteState, ProposalVoteState } from '@features/proposals/voteState';

import { Badge } from '@components/badge';
import { shortenNeuronId } from '@utils/neuron';
import { formatPercentage } from '@utils/numbers';
import { cn } from '@utils/shadcn';

// The quorum mark sits at 34% of the track. An early vote of 1% to 3% then fills a visible part of
// the track, and the rest of the track shows the way to the majority.
const QUORUM_MARK = 34;

/** The width of the track fill: two linear parts, below and above the quorum mark. */
const trackWidth = (share: number): string => {
  if (share < QUORUM_SHARE) return `${(share / QUORUM_SHARE) * QUORUM_MARK}%`;

  const aboveQuorum = Math.min(1, (share - QUORUM_SHARE) / (MAJORITY_SHARE - QUORUM_SHARE));
  // A fill past the mark is 7 px at least, so that it never looks like a stray mark.
  return `calc(${QUORUM_MARK}% + max(7px, ${aboveQuorum * (100 - QUORUM_MARK)}%))`;
};

type Props = {
  proposal: ProposalInfo;
  /** The first item shows the labels of the two marks under its track. */
  showMarks: boolean;
};

export const LandingProposalItem = ({ proposal, showMarks }: Props) => {
  const { t } = useTranslation();
  const state = getProposalVoteState(proposal);
  const showsNo = state.kind === 'failing' || state.kind === 'rejected';

  const secondsLeft = getProposalTimeLeftInSeconds(proposal);
  const votingPeriod =
    Number(proposal.deadlineTimestampSeconds ?? 0n) - Number(proposal.proposalTimestampSeconds);
  const periodLeft = votingPeriod > 0 ? Math.min(1, Number(secondsLeft) / votingPeriod) : 0;
  const timeLeft = secondsToDuration({
    seconds: secondsLeft,
    i18n: t(($) => $.common.durationUnits, { returnObjects: true }),
  });

  return (
    <Link
      to="/voting/proposals/$id"
      params={{ id: proposal.id! }}
      onClick={() => analytics.event(AnalyticsEvent.LandingProposalOpen, { section: 'open' })}
      className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-sm py-4.5 outline-offset-4 3xl:grid-cols-[minmax(0,1fr)_24rem_9rem_3.5rem] lg:grid-cols-[minmax(0,1fr)_15rem_8.5rem_3.5rem] lg:gap-7 2xl:grid-cols-[minmax(0,1fr)_20rem_9rem_3.5rem] 2xl:gap-12"
    >
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <h4 className="line-clamp-3 font-serif text-[19px] leading-[1.3] tracking-[-0.012em] break-words transition-colors group-hover:text-primary lg:line-clamp-2 lg:text-[21px]">
          {proposal.proposal?.title}
        </h4>
        <p className="mt-1 truncate font-mono text-[11.5px] text-muted-foreground">
          #{proposal.id?.toString()}
          {nonNullish(proposal.proposer) &&
            ` · ${t(($) => $.landing.proposer, { id: shortenNeuronId(proposal.proposer) })}`}
        </p>
      </div>

      <div
        className={cn(
          'col-span-2 grid gap-[7px] lg:col-span-1 lg:mt-1 lg:items-center lg:self-start',
          showMarks ? 'lg:grid-rows-[22px_6px_12px_16px]' : 'lg:grid-rows-[22px_6px_16px]',
        )}
      >
        <VoteStateWord state={state} />
        <div aria-hidden={true} className="relative h-1.5 rounded-full bg-secondary">
          <div
            className={cn(
              'landing-track-fill absolute inset-y-0 left-0 rounded-full',
              showsNo ? 'bg-red-800 dark:bg-red-400' : 'bg-emerald-800 dark:bg-emerald-400',
            )}
            style={{ width: trackWidth(showsNo ? state.noShare : state.yesShare) }}
          />
          <div
            className="absolute -inset-y-[3px] w-[1.5px] bg-foreground"
            style={{ left: `${QUORUM_MARK}%` }}
          />
        </div>
        {showMarks && (
          <div
            aria-hidden={true}
            className="relative h-3 font-mono text-[10px] tracking-[0.04em] whitespace-nowrap text-muted-foreground"
          >
            <span className="absolute -translate-x-1/2" style={{ left: `${QUORUM_MARK}%` }}>
              {t(($) => $.landing.quorumMark)}
            </span>
            <span className="absolute right-0">{t(($) => $.landing.majorityMark)}</span>
          </div>
        )}
        <p className="font-mono text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums">
          {t(($) => $.proposal.yes)}{' '}
          <span className="font-medium text-emerald-800 dark:text-emerald-400">
            {formatPercentage(state.yesShare)}
          </span>{' '}
          · {t(($) => $.proposal.no)}{' '}
          <span className="font-medium text-red-800 dark:text-red-400">
            {formatPercentage(state.noShare)}
          </span>
        </p>
      </div>

      <div className="grid w-fit gap-[7px] lg:mt-1 lg:grid-rows-[22px_6px_16px] lg:items-center lg:self-start">
        {timeLeft.length > 0 && (
          <Badge variant="secondary" className="gap-1.5 font-normal">
            <Clock className="size-3" aria-hidden={true} />
            {timeLeft}
          </Badge>
        )}
        <span aria-hidden={true} className="h-0.5 overflow-hidden rounded-full bg-border">
          <span
            className="block h-full bg-muted-foreground"
            style={{ width: `${periodLeft * 100}%` }}
          />
        </span>
      </div>

      <span className="inline-flex min-w-14 items-center justify-between gap-0.5 justify-self-end text-[13px] font-semibold tracking-[0.02em] text-foreground/80 transition-colors group-hover:text-primary lg:mt-1 lg:h-[22px] lg:self-start">
        {t(($) => $.landing.read)}
        <ChevronRight
          aria-hidden={true}
          className="size-3.5 transition-transform group-hover:translate-x-[3px] motion-reduce:transition-none"
        />
      </span>
    </Link>
  );
};

const VoteStateWord = ({ state }: { state: ProposalVoteState }) => {
  const { t } = useTranslation();

  const [word, color] = ((): [string, string] => {
    switch (state.kind) {
      case 'adopted':
        return [t(($) => $.landing.adopted), 'text-emerald-800 dark:text-emerald-400'];
      case 'rejected':
        return [t(($) => $.landing.rejected), 'text-red-800 dark:text-red-400'];
      case 'passing':
        return [t(($) => $.landing.passing), 'text-emerald-800 dark:text-emerald-400'];
      case 'failing':
        return [t(($) => $.landing.failing), 'text-red-800 dark:text-red-400'];
      case 'needsYes':
        return [
          t(($) => $.landing.needsYes, { share: formatPercentage(state.missingYesShare) }),
          'text-foreground',
        ];
    }
  })();

  return (
    <span className={cn('text-[13px] leading-tight font-medium whitespace-nowrap', color)}>
      {word}
    </span>
  );
};
