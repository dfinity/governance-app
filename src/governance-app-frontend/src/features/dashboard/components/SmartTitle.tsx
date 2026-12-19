import { nonNullish } from '@dfinity/utils';
import { Link } from '@tanstack/react-router';
import { TrendingUp } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import { Button } from '@components/button';
import { Skeleton } from '@components/Skeleton';
import { E8Sn } from '@constants/extra';
import { ICP_MAX_DISSOLVE_DELAY_SECONDS } from '@constants/neuron';
import { useGovernanceNeurons } from '@hooks/governance';
import { useIcpLedgerAccountBalance } from '@hooks/icpLedger';
import { useStakingRewards } from '@hooks/useStakingRewards';
import { bigIntDiv } from '@utils/bigInt';
import { getNeuronsAggregatedData } from '@utils/neuron';
import { formatPercentage } from '@utils/numbers';
import { isStakingRewardDataError, isStakingRewardDataReady } from '@utils/staking-rewards';

type AccountState = 'no-assets' | 'liquid-only' | 'staked';

/** Non-breaking hyphens (U+2011) keep the placeholder on one line. */
export const APY_PLACEHOLDER = '\u2011\u2011.\u2011\u2011%';

const useAccountState = (): { state: AccountState; isLoading: boolean } => {
  const neuronsQuery = useGovernanceNeurons();
  const balanceQuery = useIcpLedgerAccountBalance();

  const isLoading = neuronsQuery.isLoading || balanceQuery.isLoading;

  if (isLoading) return { state: 'no-assets', isLoading: true };

  const liquidBalance = nonNullish(balanceQuery.data?.response)
    ? bigIntDiv(balanceQuery.data.response, E8Sn)
    : 0;

  const { totalStakedAfterFees } = getNeuronsAggregatedData(neuronsQuery.data?.response);

  if (totalStakedAfterFees > 0) return { state: 'staked', isLoading: false };

  if (liquidBalance > 0) return { state: 'liquid-only', isLoading: false };

  return { state: 'no-assets', isLoading: false };
};

export function SmartTitle() {
  const { t } = useTranslation();
  const { state, isLoading } = useAccountState();
  const stakingRewards = useStakingRewards();

  if (isLoading)
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-8 w-64" />
      </div>
    );

  const title =
    state === 'no-assets'
      ? t(($) => $.home.smartTitle.noAssetsTitle)
      : state === 'liquid-only'
        ? t(($) => $.home.smartTitle.liquidOnlyTitle)
        : t(($) => $.home.smartTitle.stakedTitle);

  const subtitle =
    state === 'no-assets' ? (
      isStakingRewardDataError(stakingRewards) ? (
        <Trans
          i18nKey={($) => $.home.smartTitle.noAssetsSubtitleStatic}
          components={{ em: <em className="italic" /> }}
        />
      ) : (
        <Trans
          i18nKey={($) => $.home.smartTitle.noAssetsSubtitle}
          values={{
            value: isStakingRewardDataReady(stakingRewards)
              ? formatPercentage(
                  stakingRewards?.stakingFlowApyPreview[ICP_MAX_DISSOLVE_DELAY_SECONDS].autoStake
                    .locked,
                )
              : APY_PLACEHOLDER,
          }}
          components={{ em: <em className="italic" /> }}
        />
      )
    ) : state === 'liquid-only' ? (
      <Trans
        i18nKey={($) => $.home.smartTitle.liquidOnlySubtitle}
        components={{ em: <em className="italic" /> }}
      />
    ) : (
      <Trans
        i18nKey={($) => $.home.smartTitle.stakedSubtitle}
        components={{ em: <em className="italic" /> }}
      />
    );

  const cta =
    state === 'no-assets' ? (
      <Button asChild size="lg">
        <Link
          to="/dashboard"
          search={{ depositModal: true }}
          replace
          onClick={() =>
            analytics.event(AnalyticsEvent.AccountOpenDeposit, { source: 'dashboard_title' })
          }
        >
          {t(($) => $.home.smartTitle.noAssetsCta)}
        </Link>
      </Button>
    ) : state === 'liquid-only' ? (
      <Button asChild size="lg">
        <Link
          to="/neurons"
          search={{ openWizard: true }}
          onClick={() =>
            analytics.event(AnalyticsEvent.StakingOpenWizard, { source: 'dashboard_title' })
          }
        >
          <TrendingUp />
          {t(($) => $.home.smartTitle.liquidOnlyCta)}
        </Link>
      </Button>
    ) : null;

  return (
    <div className="flex flex-col">
      <h2 className="font-serif text-4xl font-normal wrap-anywhere text-foreground">{title}</h2>
      <div className="font-serif text-4xl wrap-anywhere text-muted-foreground">{subtitle}</div>
      {cta && <div className="mt-5">{cta}</div>}
    </div>
  );
}
