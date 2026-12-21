import { SessionGoneError } from '@icp-sdk/auth/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { DepositNotificationsStatus } from '@declarations/governance-app-backend/backend.did';

import { AnalyticsEvent } from '@features/analytics/events';
import { getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';

import { DEPOSIT_NOTIFICATIONS_OFF_KEY } from '@constants/extra';
import type { CertifiedData } from '@typings/queries';
import { CanisterResponseError, getResponseVariant } from '@utils/errors/response';
import { errorNotification, infoNotification } from '@utils/notification';
import { failedRefresh } from '@utils/query';
import { getStorageItem } from '@utils/storage';
import { ensureInitialized } from '@common/auth/internetIdentity';
import { markNotificationConsentAsked } from '@common/auth/notificationConsent';
import { getGovernanceAppActor } from '@common/canisters';
import { depositNotificationsQuery } from '@common/queries/notifications';

import { notificationConsentQuery } from './useNotificationConsent';

/** The `type` property of the notification events. */
const ANALYTICS_TYPE = 'icp_deposits';

type Variables = {
  enabled: boolean;
  /** The account that made the choice. */
  principal: string;
  source: 'login' | 'settings';
  /** Whether the click on the switch is still the last one. A login has no click. */
  isLastChoice?: () => boolean;
};

/** The user made the opposite choice, in this tab or another one, while the change waited. */
class SupersededChoiceError extends Error {}

/** Runs one change at a time in all tabs, in the order of the requests. */
const withTabLock = async (
  change: () => Promise<DepositNotificationsStatus>,
): Promise<DepositNotificationsStatus> =>
  navigator.locks ? await navigator.locks.request('nns-deposit-notifications', change) : change();

/**
 * In doubt, the opt-out wins. Any newer click stops a change to on. A change to off also needs the
 * stored state of a newer change to on, because the user can refuse the consent after the click.
 */
const isSuperseded = (enabled: boolean, isLastChoice: Variables['isLastChoice']): boolean => {
  const turnedOff = getStorageItem(DEPOSIT_NOTIFICATIONS_OFF_KEY);
  if (!isLastChoice) return enabled && turnedOff === 'true';
  return !isLastChoice() && (enabled || turnedOff === 'false');
};

const setDepositNotifications = async ({
  enabled,
  principal,
  isLastChoice,
}: Variables): Promise<DepositNotificationsStatus> => {
  // Internet Identity can answer long after the click, when another account can be signed in.
  const identity = await ensureInitialized();
  if (identity?.getPrincipal().toText() !== principal) throw new SessionGoneError();

  // The change can wait for the lock, for another change, or for the network.
  if (isSuperseded(enabled, isLastChoice)) throw new SupersededChoiceError();

  const actor = await getGovernanceAppActor({ certified: true });

  if (enabled) {
    const response = await actor.subscribe_deposit_notifications();
    if ('Ok' in response) return response.Ok;
    throw new CanisterResponseError('Subscribe refused.', getResponseVariant(response));
  }

  const response = await actor.unsubscribe_deposit_notifications();
  if ('Ok' in response) return { subscribed_at_seconds: [] };
  throw new CanisterResponseError('Unsubscribe refused.', getResponseVariant(response));
};

/**
 * Turns the deposit notifications on or off in the backend. It never revokes the consent in
 * Internet Identity, because the NNS dapp shares that consent. An error after a login is silent.
 *
 * It does not write the "turned off" state: a late success would replace a newer choice of another
 * tab. The switch writes it on the click.
 */
export const useSetDepositNotifications = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const getErrorMessage = (error: Error, enabled: boolean) => {
    if (error instanceof SessionGoneError) return t(($) => $.notifications.deposits.sessionGone);
    if (error instanceof CanisterResponseError && error.variant === 'TooManySubscribers') {
      return t(($) => $.notifications.deposits.tooManySubscribers);
    }
    return enabled
      ? t(($) => $.notifications.deposits.enableError)
      : t(($) => $.notifications.deposits.disableError);
  };

  return useMutation({
    mutationFn: (variables: Variables) => withTabLock(() => setDepositNotifications(variables)),
    // One at a time, so the last choice wins. The lock does the same for the other tabs.
    scope: { id: 'deposit-notifications' },
    onSuccess: async (response, { enabled, principal, source }) => {
      // The user gave the consent before, so the next login has nothing to ask.
      if (enabled) markNotificationConsentAsked();
      analytics.event(AnalyticsEvent.NotificationToggle, {
        type: ANALYTICS_TYPE,
        enabled: `${enabled}`,
        source,
      });

      const { queryKey } = depositNotificationsQuery(principal);
      // A read that started before the change must not overwrite it.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueriesData<CertifiedData<DepositNotificationsStatus>>(
        { queryKey },
        (old) => old && { ...old, response },
      );
      void queryClient.invalidateQueries({ queryKey }).catch(failedRefresh);

      if (!enabled) return;

      const consentQuery = notificationConsentQuery(principal);
      // A read from before the consent must not hide it.
      await queryClient.cancelQueries({ queryKey: consentQuery.queryKey });
      if (source === 'login') {
        void queryClient
          .invalidateQueries({ queryKey: consentQuery.queryKey })
          .catch(failedRefresh);
        return;
      }

      // The user can pick another identity in Internet Identity, which gives the consent to that
      // one. The switch then shows off, so tell why.
      const consent = await queryClient
        .fetchQuery({ ...consentQuery, staleTime: 0 })
        .catch(() => undefined);
      if (consent === 'missing') {
        infoNotification({ description: t(($) => $.notifications.consent.declined) });
      }
    },
    onError: (error, { enabled, source }) => {
      // The newer choice reports its own result.
      if (error instanceof SupersededChoiceError) return;

      analytics.event(AnalyticsEvent.NotificationToggleError, {
        type: ANALYTICS_TYPE,
        enabled: `${enabled}`,
        source,
        reason: error instanceof SessionGoneError ? 'session_gone' : getErrorReason(error),
      });
      if (source === 'settings') {
        errorNotification({ description: getErrorMessage(error, enabled) });
      }
    },
  });
};
