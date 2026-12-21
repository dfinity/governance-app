import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import {
  type ConsentResult,
  markNotificationConsentAsked,
  setDepositNotificationsTurnedOff,
  setLoginConsent,
  takeLoginConsent,
  wasNotificationConsentAsked,
} from '@common/auth/notificationConsent';

import { useLoginNotificationConsent } from './useLoginNotificationConsent';

const { mutate, auth, storage } = vi.hoisted(() => ({
  mutate: vi.fn(),
  auth: { principal: undefined as string | undefined },
  storage: new Map<string, string>(),
}));

vi.mock('@utils/storage', () => ({
  getStorageItem: (key: string) => storage.get(key) ?? null,
  setStorageItem: (key: string, value: string) => storage.set(key, value),
}));
vi.mock('./useSetDepositNotifications', () => ({ useSetDepositNotifications: () => ({ mutate }) }));
vi.mock('@features/analytics/service', () => ({ analytics: { event: vi.fn() } }));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({
    identity: auth.principal
      ? { getPrincipal: () => ({ toText: () => auth.principal }) }
      : undefined,
  }),
}));

const SUBSCRIBE = { enabled: true, principal: 'alice', source: 'login' };
const answer = (result: ConsentResult, principal = 'alice') =>
  act(() => setLoginConsent({ principal, result }));

describe('useLoginNotificationConsent', () => {
  beforeEach(() => {
    storage.clear();
    mutate.mockClear();
    vi.mocked(analytics.event).mockClear();
    takeLoginConsent();
    auth.principal = 'alice';
  });

  it('subscribes one time after the user allows the notifications', () => {
    const { rerender } = renderHook(() => useLoginNotificationConsent(), { wrapper: StrictMode });
    answer('granted');
    rerender();

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(SUBSCRIBE);
    // A failed subscribe is repaired at the next login.
    expect(wasNotificationConsentAsked()).toBe(false);
    expect(analytics.event).toHaveBeenCalledWith(AnalyticsEvent.NotificationConsent, {
      result: 'granted',
      source: 'login',
    });
  });

  it('uses an answer from before the session starts', () => {
    auth.principal = undefined;
    const { rerender } = renderHook(() => useLoginNotificationConsent());
    answer('granted');
    expect(mutate).not.toHaveBeenCalled();

    auth.principal = 'alice';
    rerender();
    expect(mutate).toHaveBeenCalledWith(SUBSCRIBE);
  });

  it.each(['declined', 'failed'] as const)('remembers a %s answer', (result) => {
    renderHook(() => useLoginNotificationConsent());
    answer(result);

    expect(mutate).not.toHaveBeenCalled();
    expect(wasNotificationConsentAsked()).toBe(true);
  });

  it('asks again later when Internet Identity does not support notifications', () => {
    renderHook(() => useLoginNotificationConsent());
    answer('unsupported');

    expect(mutate).not.toHaveBeenCalled();
    expect(wasNotificationConsentAsked()).toBe(false);
  });

  it('does not subscribe another account', () => {
    renderHook(() => useLoginNotificationConsent());
    answer('granted', 'bob');

    expect(mutate).not.toHaveBeenCalled();
  });

  it('keeps the deposits off when the user turned them off while the question was open', () => {
    renderHook(() => useLoginNotificationConsent());
    setDepositNotificationsTurnedOff(true);
    answer('granted');

    expect(mutate).not.toHaveBeenCalled();
    expect(wasNotificationConsentAsked()).toBe(true);
  });

  it('keeps a newer answer from Settings', () => {
    renderHook(() => useLoginNotificationConsent());
    markNotificationConsentAsked();
    answer('granted');

    expect(mutate).not.toHaveBeenCalled();
  });
});
