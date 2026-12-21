import type { AuthClient } from '@icp-sdk/auth/client';
import { NotificationsUnsupportedError } from '@icp-sdk/auth/client';

import { NOTIFICATION_CONSENT_ASKED_KEY } from '@constants/extra';
import { getStorageItem, setStorageItem } from '@utils/storage';

/**
 * The answer of Internet Identity to a consent request. `failed` also covers a window that the
 * user closed before an answer.
 */
export type ConsentResult = 'granted' | 'declined' | 'failed' | 'unsupported';

/**
 * Opens Internet Identity in the current task, so nothing may be awaited before the call. It never
 * rejects.
 */
export const requestConsent = async (client: AuthClient): Promise<ConsentResult> => {
  try {
    const { granted } = await client.requestNotificationConsent();
    return granted ? 'granted' : 'declined';
  } catch (err) {
    if (err instanceof NotificationsUnsupportedError) return 'unsupported';
    console.error('Internet Identity: no answer to the notification consent.', err);
    return 'failed';
  }
};

/**
 * Whether the user of this browser already answered the question, at a login or in Settings.
 *
 * The state is for the browser, not for the account: the account is unknown before the sign-in.
 * Internet Identity answers `granted` with no screen when it holds the consent, so a login that
 * asks again can turn on what the user turned off. Thus nothing clears the state. Another account
 * in the same browser uses the switch in Settings.
 */
export const wasNotificationConsentAsked = (): boolean =>
  getStorageItem(NOTIFICATION_CONSENT_ASKED_KEY) === 'true';

export const markNotificationConsentAsked = (): void =>
  setStorageItem(NOTIFICATION_CONSENT_ASKED_KEY, 'true');

/** The consent answer of a login, and the account that signed in. */
export type LoginConsent = { principal: string; result: ConsentResult };

let loginConsent: LoginConsent | undefined;
const listeners = new Set<() => void>();

export const setLoginConsent = (next: LoginConsent) => {
  loginConsent = next;
  listeners.forEach((listener) => listener());
};

export const getLoginConsent = (): LoginConsent | undefined => loginConsent;

/** Returns the answer one time. */
export const takeLoginConsent = (): LoginConsent | undefined => {
  const taken = loginConsent;
  loginConsent = undefined;
  return taken;
};

export const subscribeLoginConsent = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
