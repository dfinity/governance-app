import { nonNullish } from '@dfinity/utils';
import { useLayoutEffect } from 'react';

import { analytics } from '@features/analytics/service';

import { useInternetIdentity } from '@hooks/useInternetIdentity';

// Set by `useAnalyticsProperties` for the signed-in user only.
const SESSION_PROPERTIES = ['has_neurons'];

/**
 * Keeps the `signed_in` property of every event in sync with the session, so signed-out readers
 * can be told apart, and removes the properties of an ended session.
 */
export const useSignedInProperty = () => {
  const { identity } = useInternetIdentity();
  const signedIn = nonNullish(identity) ? 'yes' : 'no';

  // A layout effect runs before the passive effects of the children, which can start the tracker
  // or send an event.
  useLayoutEffect(() => {
    if (signedIn === 'no') analytics.removeProperties(SESSION_PROPERTIES);
    analytics.setProperties({ signed_in: signedIn });
  }, [signedIn]);
};
