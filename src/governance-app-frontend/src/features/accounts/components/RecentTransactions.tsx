import { isNullish, nonNullish } from '@dfinity/utils';
import { TriangleAlert } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import { txConfig } from '@features/transactions/utils/txConfig';

import { Card, CardContent, CardHeader } from '@components/Card';
import { SensitiveValue } from '@components/SensitiveValue';
import { SkeletonTransactionRows } from '@components/skeletons/SkeletonTransactionList';
import { E8Sn } from '@constants/extra';
import { bigIntDiv } from '@utils/bigInt';
import { secondsToDate } from '@utils/date';
import { shortenId } from '@utils/id';
import { formatNumber } from '@utils/numbers';
import { cn } from '@utils/shadcn';

import { useRecentTransactions } from '../hooks/useRecentTransactions';
import { type AccountTransaction } from '../types';

export const RecentTransactions = () => {
  const { t } = useTranslation();
  const { data: transactions, isLoading } = useRecentTransactions();

  return (
    <Card className="h-fit">
      <CardHeader>
        <p className="text-sm tracking-wide text-muted-foreground uppercase">
          {t(($) => $.accounts.recentTransactions)}
        </p>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {isLoading ? (
          <SkeletonTransactionRows />
        ) : transactions && transactions.length > 0 ? (
          transactions.map((tx) => <TransactionRow key={`${tx.accountId}-${tx.id}`} tx={tx} />)
        ) : (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {t(($) => $.accounts.noTransactions)}
          </p>
        )}
      </CardContent>
    </Card>
  );
};

const SUSPICIOUS_ICON_CLASSES =
  'bg-amber-200/30 text-amber-800 dark:bg-amber-100/10 dark:text-amber-200';
const SUSPICIOUS_TEXT_CLASSES = 'text-amber-800 dark:text-amber-200';

function TransactionRow({ tx }: { tx: AccountTransaction }) {
  const { t } = useTranslation();
  const amountICP = bigIntDiv(tx.amountE8s, E8Sn);
  const config = txConfig[tx.type];
  const { sign, rowLabelKey, addressDirection } = config;
  const Icon = tx.suspicious ? TriangleAlert : config.icon;
  const iconBgClasses = tx.suspicious ? SUSPICIOUS_ICON_CLASSES : config.iconBgClasses;
  const amountClasses = tx.suspicious ? 'text-muted-foreground' : config.amountClasses;

  // A suspicious row never shows the sender: the attacker wants the user to copy it.
  const counterparty = tx.suspicious ? (
    <span className={cn('truncate text-xs', SUSPICIOUS_TEXT_CLASSES)}>
      {t(($) => $.accounts.unrecognizedSender)}
    </span>
  ) : nonNullish(tx.counterparty) && nonNullish(addressDirection) ? (
    <span className="truncate text-xs text-muted-foreground">
      <Trans
        i18nKey={($) => $.account[addressDirection]}
        values={{ address: tx.counterpartyName ?? shortenId(tx.counterparty, 6) }}
        components={{
          address: (
            <span className={cn('font-medium', isNullish(tx.counterpartyName) && 'font-mono')} />
          ),
        }}
      />
    </span>
  ) : null;

  return (
    <div className="flex items-center gap-3" data-testid="recent-transaction-row">
      <div className={cn('shrink-0 rounded-full p-2.5', iconBgClasses)}>
        <Icon className="size-4" />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-semibold">
          <Trans
            i18nKey={($) => $.accounts[rowLabelKey]}
            values={{ account: tx.accountName }}
            components={{ account: <span className="font-normal text-muted-foreground" /> }}
          />
        </span>
        {counterparty}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <span className={cn('text-sm font-semibold', amountClasses)}>
          <SensitiveValue size="sm">
            {sign}
            {t(($) => $.common.inIcp, {
              value: formatNumber(amountICP, { minFraction: 2, maxFraction: 8 }),
            })}
          </SensitiveValue>
        </span>
        <span className="text-xs text-muted-foreground">{secondsToDate(tx.timestamp)}</span>
      </div>
    </div>
  );
}
