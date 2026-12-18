import { isNullish } from '@dfinity/utils';
import { Fragment, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AnimatedNumber } from '@components/AnimatedNumber';
import { Separator } from '@components/Separator';
import { Skeleton } from '@components/Skeleton';
import { useGovernanceProposal } from '@hooks/governance';
import { useTvlValue } from '@hooks/useTvlValue';
import { cn } from '@utils/shadcn';

const PARTICIPANTS = 57986;

type Props = {
  /** `hero`: large, in the login hero. `masthead`: small, beside the proposals title. */
  variant: 'hero' | 'masthead';
  className?: string;
};

/** The governance statistics of the login page. */
export const LoginStats = ({ variant, className }: Props) => {
  const { t } = useTranslation();
  const { tvl, formatTvl, isLoading: isTvlLoading, isError: isTvlError } = useTvlValue();
  const proposalsQuery = useGovernanceProposal();
  const totalProposals = proposalsQuery?.data?.response?.id ?? 0n;
  const allStatsReady = !isTvlLoading && !proposalsQuery?.isLoading;
  const isHero = variant === 'hero';

  const stats: { label: string; skeletonClassName: string; value: ReactNode }[] = [
    {
      label: t(($) => $.login.totalProposals),
      skeletonClassName: isHero ? 'h-7 w-30 md:h-8' : 'h-4 w-20 lg:h-5',
      value: proposalsQuery?.isError ? (
        '-/-'
      ) : (
        <AnimatedNumber
          value={Number(totalProposals)}
          formatOptions={{ minFraction: 0, maxFraction: 0 }}
        />
      ),
    },
    {
      label: t(($) => $.login.participants),
      skeletonClassName: isHero ? 'h-7 w-26 md:h-8' : 'h-4 w-16 lg:h-5',
      value: (
        <AnimatedNumber value={PARTICIPANTS} formatOptions={{ minFraction: 0, maxFraction: 0 }} />
      ),
    },
    {
      label: t(($) => $.login.tvl),
      skeletonClassName: isHero ? 'h-7 w-52 md:h-8' : 'h-4 w-32 lg:h-5',
      value:
        isTvlError || isNullish(tvl) ? '-' : <AnimatedNumber value={tvl} formatter={formatTvl} />,
    },
  ];

  return (
    <dl
      className={cn(
        isHero
          ? 'flex flex-col gap-8 wrap-anywhere md:@min-[44rem]:h-13 md:@min-[44rem]:flex-row md:@min-[44rem]:gap-16 md:@min-[44rem]:wrap-normal'
          : 'flex flex-wrap gap-x-5.5 gap-y-4 lg:h-9.5 lg:flex-nowrap lg:gap-7',
        className,
      )}
    >
      {stats.map(({ label, skeletonClassName, value }, index) => (
        <Fragment key={label}>
          {index > 0 && (
            <Separator
              orientation="vertical"
              className={cn(
                'hidden bg-muted-foreground/25 dark:bg-muted-foreground/50',
                isHero ? 'md:@min-[44rem]:block' : 'lg:block',
              )}
              aria-hidden={true}
            />
          )}
          <div className="flex flex-col-reverse gap-1">
            <dt
              className={cn(
                'font-sans font-light text-muted-foreground',
                isHero ? 'text-sm tracking-wider' : 'text-[11px] tracking-wide lg:text-xs',
              )}
            >
              {label}
            </dt>
            <dd
              className={cn(
                'font-mono leading-none font-medium',
                isHero ? 'text-2xl md:text-3xl' : 'text-[15px] lg:text-lg',
              )}
            >
              {allStatsReady ? value : <Skeleton className={skeletonClassName} />}
            </dd>
          </div>
        </Fragment>
      ))}
    </dl>
  );
};
