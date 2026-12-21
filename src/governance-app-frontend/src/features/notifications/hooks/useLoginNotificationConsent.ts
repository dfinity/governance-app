import { isNullish } from '@dfinity/utils';
import { useEffect, useSyncExternalStore } from 'react';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import { useInternetIdentity } from '@hooks/useInternetIdentity';
import {
  areDepositNotificationsTurnedOff,
  getLoginConsent,
  markNotificationConsentAsked,
  subscribeLoginConsent,
  takeLoginConsent,
  wasNotificationConsentAsked,
} from '@common/auth/notificationConsent';

import { useSetDepositNotifications } from './useSetDepositNotifications';

/** Subscribes the user who allowed notifications during the login. */
export const useLoginNotificationConsent = () => {
  const { identity } = useInternetIdentity();
  const principal = identity?.getPrincipal().toText();
  const loginConsent = useSyncExternalStore(subscribeLoginConsent, getLoginConsent);
  const { mutate } = useSetDepositNotifications();

  useEffect(() => {
    if (isNullish(loginConsent) || isNullish(principal)) return;

    const taken = takeLoginConsent();
    if (taken?.principal !== principal) return;

    const { result } = taken;
    analytics.event(AnalyticsEvent.NotificationConsent, { result, source: 'login' });

    // The user answered in Settings while the question was open. That answer is newer.
    if (wasNotificationConsentAsked()) return;

    if (result === 'granted' && !areDepositNotificationsTurnedOff()) {
      // Marks the question as answered on success only, so the next login repairs a failure.
      mutate({ enabled: true, principal, source: 'login' });
    } else if (result !== 'unsupported') {
      markNotificationConsentAsked();
    }
  }, [loginConsent, principal, mutate]);
};
