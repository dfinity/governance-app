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
  className?: string;
};

/** The governance statistics of the login page, beside the title of the open proposals. */
export const LoginStats = ({ className }: Props) => {
  const { t } = useTranslation();
  const { tvl, formatTvl, isLoading: isTvlLoading, isError: isTvlError } = useTvlValue();
  const proposalsQuery = useGovernanceProposal();
  const totalProposals = proposalsQuery?.data?.response?.id ?? 0n;
  const allStatsReady = !isTvlLoading && !proposalsQuery?.isLoading;

  const stats: { label: string; skeletonClassName: string; value: ReactNode }[] = [
    {
      label: t(($) => $.login.totalProposals),
      skeletonClassName: 'h-4 w-20 lg:h-[22px] lg:w-24 2xl:h-7 2xl:w-30',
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
      skeletonClassName: 'h-4 w-16 lg:h-[22px] lg:w-20 2xl:h-7 2xl:w-26',
      value: (
        <AnimatedNumber value={PARTICIPANTS} formatOptions={{ minFraction: 0, maxFraction: 0 }} />
      ),
    },
    {
      label: t(($) => $.login.tvl),
      skeletonClassName: 'h-4 w-32 lg:h-[22px] lg:w-40 2xl:h-7 2xl:w-52',
      value:
        isTvlError || isNullish(tvl) ? '-' : <AnimatedNumber value={tvl} formatter={formatTvl} />,
    },
  ];

  return (
    <dl
      className={cn(
        'flex flex-wrap gap-x-5.5 gap-y-4 lg:h-11.5 lg:flex-nowrap lg:gap-7 2xl:h-13.5 2xl:gap-12',
        className,
      )}
    >
      {stats.map(({ label, skeletonClassName, value }, index) => (
        <Fragment key={label}>
          {index > 0 && (
            <Separator
              orientation="vertical"
              className="hidden bg-muted-foreground/25 lg:block dark:bg-muted-foreground/50"
              aria-hidden={true}
            />
          )}
          <div className="flex flex-col-reverse gap-1">
            <dt className="font-sans text-[11px] font-light tracking-wide text-muted-foreground lg:text-[13px] 2xl:text-sm 2xl:tracking-wider">
              {label}
            </dt>
            <dd className="font-mono text-[15px] leading-none font-medium lg:text-[22px] 2xl:text-[28px]">
              {allStatsReady ? value : <Skeleton className={skeletonClassName} />}
            </dd>
          </div>
        </Fragment>
      ))}
    </dl>
  );
};
