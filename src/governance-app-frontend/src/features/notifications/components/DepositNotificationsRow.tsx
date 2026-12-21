import { SessionGoneError } from '@icp-sdk/auth/client';
import { nonNullish } from '@dfinity/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import { Button } from '@components/button';
import { Skeleton } from '@components/Skeleton';
import { Spinner } from '@components/Spinner';
import { Switch } from '@components/Switch';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { useLogout } from '@hooks/useLogout';
import { errorNotification, infoNotification } from '@utils/notification';
import { requestNotificationConsent } from '@common/auth/internetIdentity';
import {
  markNotificationConsentAsked,
  setDepositNotificationsTurnedOff,
} from '@common/auth/notificationConsent';
import { refetchCertifiedQuery } from '@common/queries/certified';
import { depositNotificationsQuery } from '@common/queries/notifications';

import { useDepositNotifications } from '../hooks/useDepositNotifications';
import { notificationConsentQuery, useNotificationConsent } from '../hooks/useNotificationConsent';
import { useSetDepositNotifications } from '../hooks/useSetDepositNotifications';

// Outside the component, because a consent request goes on after the user leaves Settings.
let lastChoice = 0;
const startChoice = () => ++lastChoice;
const isLastChoice = (choice: number) => choice === lastChoice;

export const DepositNotificationsRow = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { identity } = useInternetIdentity();
  const principal = identity?.getPrincipal().toText();
  const logout = useLogout('notifications');
  const status = useDepositNotifications();
  const consent = useNotificationConsent();
  const { mutate, isPending } = useSetDepositNotifications();
  const [isAsking, setIsAsking] = useState(false);

  const isSubscribed = nonNullish(status.data?.response.subscribed_at_seconds[0]);
  // Without a current consent answer, the state of the backend is the best one to show. A failed
  // read keeps the old answer in `data`.
  const isOn = isSubscribed && (consent.isError || consent.data !== 'missing');
  const isSessionGone = consent.error instanceof SessionGoneError;
  const isBusy = isAsking || isPending;

  const turnOn = async (account: string) => {
    // Opens Internet Identity, so it must stay the first call of the click.
    const request = requestNotificationConsent();
    const choice = startChoice();
    setIsAsking(true);
    const result = await request;
    setIsAsking(false);
    analytics.event(AnalyticsEvent.NotificationConsent, { result, source: 'settings' });

    if (result === 'unsupported') {
      infoNotification({ description: t(($) => $.notifications.consent.unsupported) });
      // Hides the section. A read that started before must not show it again.
      const { queryKey } = notificationConsentQuery(account);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, 'unsupported');
      return;
    }

    markNotificationConsentAsked();
    // The user used the switch again while this answer was open.
    if (!isLastChoice(choice)) return;

    if (result === 'granted') {
      mutate({ enabled: true, principal: account, source: 'settings' });
    } else if (result === 'declined') {
      infoNotification({ description: t(($) => $.notifications.consent.declined) });
    } else {
      errorNotification({ description: t(($) => $.notifications.consent.failed) });
    }
  };

  const handleClick = () => {
    if (!principal) return;

    if (!isOn) {
      void turnOn(principal);
      return;
    }

    startChoice();
    // Before the call, so that no later login turns the notifications on, also if the call fails.
    setDepositNotificationsTurnedOff(true);
    mutate({ enabled: false, principal, source: 'settings' });
  };

  const renderControl = () => {
    if (isSessionGone) {
      return (
        <Button variant="outline" size="sm" className="shrink-0" onClick={logout}>
          {t(($) => $.notifications.deposits.signIn)}
        </Button>
      );
    }

    if (status.isLoading || consent.isLoading) {
      return <Skeleton className="h-[1.15rem] w-8 shrink-0 rounded-full" />;
    }

    if (status.isError) {
      return (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() =>
            refetchCertifiedQuery(queryClient, depositNotificationsQuery(principal).queryKey)
          }
        >
          {t(($) => $.common.retry)}
        </Button>
      );
    }

    return (
      <div className="flex shrink-0 items-center gap-2">
        {isBusy && <Spinner className="text-muted-foreground" />}
        <Switch
          checked={isOn}
          // `click`, not `onCheckedChange`: Internet Identity opens only from the click itself.
          onClick={handleClick}
          disabled={isBusy}
          aria-label={t(($) => $.notifications.deposits.aria.toggle)}
        />
      </div>
    );
  };

  return (
    <div className="flex items-start justify-between gap-4" data-testid="deposit-notifications-row">
      <div className="space-y-1">
        <p className="leading-none font-medium">{t(($) => $.notifications.deposits.title)}</p>
        <p className="text-sm text-muted-foreground">
          {t(($) => $.notifications.deposits.description)}
        </p>
        {isSessionGone ? (
          <p className="text-sm text-muted-foreground">
            {t(($) => $.notifications.deposits.sessionGone)}
          </p>
        ) : (
          status.isError && (
            <p className="text-sm text-muted-foreground">
              {t(($) => $.notifications.deposits.loadError)}
            </p>
          )
        )}
      </div>
      {renderControl()}
    </div>
  );
};
