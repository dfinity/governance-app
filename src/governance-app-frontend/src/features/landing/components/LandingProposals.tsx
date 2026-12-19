import { ProposalInfo, Topic } from '@icp-sdk/canisters/nns';
import { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@components/button';
import { Skeleton } from '@components/Skeleton';
import { SkeletonScreen } from '@components/skeletons/SkeletonScreen';
import { cn } from '@utils/shadcn';

import { useLandingOpenProposals } from '../hooks/useLandingOpenProposals';
import { LandingProposalItem } from './LandingProposalItem';
import { TopicLabel } from './TopicLabel';

// From this count, the proposals group by topic. Below it, most groups would have one proposal.
const GROUP_BY_TOPIC_FROM = 6;

type ProposalGroup = { topic: Topic; proposals: ProposalInfo[]; isGroup: boolean };

/** One group for each topic, in the order of the newest proposal, or one row for each proposal. */
const groupProposals = (proposals: ProposalInfo[]): ProposalGroup[] => {
  if (proposals.length < GROUP_BY_TOPIC_FROM) {
    return proposals.map((proposal) => ({
      topic: proposal.topic,
      proposals: [proposal],
      isGroup: false,
    }));
  }

  const byTopic = new Map<Topic, ProposalInfo[]>();
  for (const proposal of proposals) {
    byTopic.set(proposal.topic, [...(byTopic.get(proposal.topic) ?? []), proposal]);
  }
  return Array.from(byTopic, ([topic, list]) => ({ topic, proposals: list, isGroup: true }));
};

const TITLE_ID = 'landing-proposals-title';

/** The proposals that still take votes, below the login hero, for a visitor with no session. */
export const LandingProposals = ({ stats }: { stats: ReactNode }) => {
  const { t } = useTranslation();
  const { proposals, isLoading, isError, isRetrying, retry } = useLandingOpenProposals();
  const count = proposals.length;
  const isReady = !isLoading && !isError;

  return (
    <section aria-labelledby={TITLE_ID} className="relative z-10 3xl:mx-auto 3xl:max-w-[2000px]">
      <div className="@container px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-12 sm:pb-30">
        <div className="grid gap-6 border-t-2 border-foreground pt-7 pb-6 lg:@min-[48rem]:grid-cols-[minmax(0,1fr)_auto] lg:@min-[48rem]:items-end lg:@min-[48rem]:gap-12 dark:border-foreground/75">
          <h2
            id={TITLE_ID}
            className="font-serif text-[2.125rem] leading-[1.05] tracking-tight text-balance sm:text-[2.5rem] lg:text-[2.75rem]"
          >
            <Trans
              i18nKey={($) =>
                !isReady
                  ? $.landing.title
                  : count === 0
                    ? $.landing.noOpenTitle
                    : count === 1
                      ? $.landing.openTitleOne
                      : $.landing.openTitle
              }
              values={{ count }}
              components={{ em: <em className="text-primary italic" /> }}
            />
          </h2>
          {stats}
        </div>

        {isLoading && (
          <SkeletonScreen className="grid gap-4 border-t border-border pt-7">
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-6 w-3/4" />
          </SkeletonScreen>
        )}

        {isError && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3.5"
          >
            <p className="text-sm text-muted-foreground">{t(($) => $.landing.error)}</p>
            <Button variant="outline" size="sm" disabled={isRetrying} onClick={retry}>
              {t(($) => $.common.retry)}
            </Button>
          </div>
        )}

        {isReady && count > 0 && (
          <>
            <p className="border-t border-border py-3.5 text-sm leading-normal text-muted-foreground">
              <span className="block max-w-[78ch]">{t(($) => $.landing.rule)}</span>
            </p>
            {groupProposals(proposals).map(({ topic, proposals: items, isGroup }, groupIndex) => (
              <div
                key={`${topic}-${items[0].id}`}
                className={cn(
                  'grid gap-1 border-t border-border xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-10 2xl:grid-cols-[16rem_minmax(0,1fr)] 2xl:gap-14',
                  isGroup ? 'pt-7 pb-2 xl:pb-3.5' : 'pt-5 pb-1 xl:pt-6 xl:pb-2',
                )}
              >
                <TopicLabel topic={topic} count={isGroup ? items.length : undefined} />
                <ul className="divide-y divide-border xl:-mt-4.5">
                  {items.map((proposal, index) => (
                    <li key={proposal.id?.toString()}>
                      <LandingProposalItem
                        proposal={proposal}
                        showMarks={groupIndex === 0 && index === 0}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
};
