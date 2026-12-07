import { nonNullish } from '@dfinity/utils';
import { useEffect } from 'react';

import { analytics } from '@features/analytics/service';

import { useInternetIdentity } from '@hooks/useInternetIdentity';

// Set by `useAnalyticsProperties` for the signed-in user only.
const SESSION_PROPERTIES = ['has_neurons'];

/**
 * Keeps the `signed_in` property of every event in sync with the session, so signed-out readers
 * can be told apart, and removes the properties of an ended session. Call it before the hook that starts the tracker, so the first pageview has it.
 */
export const useSignedInProperty = () => {
  const { identity } = useInternetIdentity();
  const signedIn = nonNullish(identity) ? 'yes' : 'no';

  useEffect(() => {
    if (signedIn === 'no') analytics.removeProperties(SESSION_PROPERTIES);
    analytics.setProperties({ signed_in: signedIn });
  }, [signedIn]);
};
