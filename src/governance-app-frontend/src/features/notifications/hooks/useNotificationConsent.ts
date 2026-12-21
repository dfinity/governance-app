import { SessionGoneError } from '@icp-sdk/auth/client';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { QUERY_KEYS } from '@utils/query';
import { isNotificationConsentGranted } from '@common/auth/internetIdentity';

export type NotificationConsentStatus = 'granted' | 'missing' | 'unsupported';

export const notificationConsentQuery = (principal: string | undefined) =>
  queryOptions<NotificationConsentStatus>({
    queryKey: [QUERY_KEYS.INTERNET_IDENTITY.NOTIFICATION_CONSENT, principal],
    queryFn: async () => ((await isNotificationConsentGranted()) ? 'granted' : 'missing'),
    // The user can change the consent in Internet Identity or in the NNS dapp. But a read does not
    // report `unsupported`, so that answer stays until the page reloads, or the hidden section
    // would show again.
    staleTime: ({ state }) => (state.data === 'unsupported' ? Infinity : 0),
    gcTime: Infinity,
    refetchOnWindowFocus: true,
    retry: (failureCount, error) => !(error instanceof SessionGoneError) && failureCount < 1,
  });

/** The consent that Internet Identity holds. Uncertified, so use it only to show the state. */
export const useNotificationConsent = () => {
  const { identity } = useInternetIdentity();

  return useQuery({
    ...notificationConsentQuery(identity?.getPrincipal().toText()),
    enabled: !!identity,
  });
};
