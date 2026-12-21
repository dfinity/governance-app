import '@/i18n/config';

import { SessionGoneError } from '@icp-sdk/auth/client';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import { errorNotification, infoNotification } from '@utils/notification';
import type { ConsentResult } from '@common/auth/notificationConsent';
import {
  areDepositNotificationsTurnedOff,
  markNotificationConsentAsked,
  setDepositNotificationsTurnedOff,
  setLoginConsent,
  shouldAskConsentAtLogin,
  wasNotificationConsentAsked,
} from '@common/auth/notificationConsent';

import { useLoginNotificationConsent } from '../hooks/useLoginNotificationConsent';
import { NotificationsSection } from './NotificationsSection';

const { actor, auth, storage, logout } = vi.hoisted(() => ({
  actor: {
    subscribed: false,
    subscribe_deposit_notifications: vi.fn(),
    unsubscribe_deposit_notifications: vi.fn(),
    get_deposit_notifications_status: vi.fn(),
  },
  auth: {
    principal: 'alice',
    requestNotificationConsent: vi.fn<() => Promise<ConsentResult>>(),
    isNotificationConsentGranted: vi.fn<() => Promise<boolean>>(),
  },
  storage: new Map<string, string>(),
  logout: vi.fn(),
}));

const identityOf = (principal: string) => ({ getPrincipal: () => ({ toText: () => principal }) });

vi.mock('@utils/storage', () => ({
  getStorageItem: (key: string) => storage.get(key) ?? null,
  setStorageItem: (key: string, value: string) => storage.set(key, value),
}));
vi.mock('@utils/notification', () => ({
  errorNotification: vi.fn(),
  infoNotification: vi.fn(),
  warningNotification: vi.fn(),
}));
vi.mock('@features/analytics/service', () => ({ analytics: { event: vi.fn() } }));
vi.mock('@common/canisters', () => ({ getGovernanceAppActor: async () => actor }));
vi.mock('@common/auth/internetIdentity', () => ({
  ensureInitialized: async () => identityOf(auth.principal),
  requestNotificationConsent: auth.requestNotificationConsent,
  isNotificationConsentGranted: auth.isNotificationConsentGranted,
}));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: identityOf('alice') }),
}));
vi.mock('@hooks/useLogout', () => ({ useLogout: () => logout }));

const statusOf = (subscribed: boolean) => ({
  Ok: { subscribed_at_seconds: subscribed ? [1_700_000_000n] : [] },
});

const LoginConsent = () => {
  useLoginNotificationConsent();
  return null;
};

const returnToTab = () =>
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

// As in the app, where no query loads again on focus by default.
const createClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

const renderSection = (client = createClient()) => {
  const view = render(
    <QueryClientProvider client={client}>
      <LoginConsent />
      <NotificationsSection />
    </QueryClientProvider>,
  );
  return { ...view, client };
};

/** What the switch of another tab writes. */
const chooseInOtherTab = (off: boolean) => {
  setDepositNotificationsTurnedOff(off);
  storage.set('nns-deposit-notifications-choice', 'other-tab');
};

const findSwitch = () => screen.findByRole('switch', { name: 'Toggle ICP deposit notifications' });
const expectSwitch = (state: 'on' | 'off', timeout = 1_000) =>
  waitFor(
    () => {
      const element = screen.getByRole('switch') as HTMLButtonElement;
      expect(element.getAttribute('aria-checked')).toBe(state === 'on' ? 'true' : 'false');
      expect(element.disabled).toBe(false);
    },
    { timeout },
  );

describe('NotificationsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    storage.clear();
    auth.principal = 'alice';
    actor.subscribed = false;
    actor.get_deposit_notifications_status.mockImplementation(async () =>
      statusOf(actor.subscribed),
    );
    actor.subscribe_deposit_notifications.mockImplementation(async () => {
      actor.subscribed = true;
      return statusOf(true);
    });
    actor.unsubscribe_deposit_notifications.mockImplementation(async () => {
      actor.subscribed = false;
      return { Ok: null };
    });
    auth.requestNotificationConsent.mockResolvedValue('granted');
    auth.isNotificationConsentGranted.mockResolvedValue(true);
  });

  it('asks for the consent in the click, then subscribes', async () => {
    renderSection();
    fireEvent.click(await findSwitch());

    // With no wait in between, or the browser blocks the window.
    expect(auth.requestNotificationConsent).toHaveBeenCalledTimes(1);
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();

    await expectSwitch('on');
    expect(actor.subscribe_deposit_notifications).toHaveBeenCalledTimes(1);
    expect(wasNotificationConsentAsked()).toBe(true);
    expect(analytics.event).toHaveBeenCalledWith(AnalyticsEvent.NotificationConsent, {
      result: 'granted',
      source: 'settings',
    });
    expect(analytics.event).toHaveBeenCalledWith(AnalyticsEvent.NotificationToggle, {
      type: 'icp_deposits',
      enabled: 'true',
      source: 'settings',
    });
  });

  it('only unsubscribes when the user turns it off, and stops the question at login', async () => {
    actor.subscribed = true;
    renderSection();
    await expectSwitch('on');
    fireEvent.click(screen.getByRole('switch'));

    await expectSwitch('off');
    expect(actor.unsubscribe_deposit_notifications).toHaveBeenCalledTimes(1);
    expect(auth.requestNotificationConsent).not.toHaveBeenCalled();
    expect(areDepositNotificationsTurnedOff()).toBe(true);
    // The choice is for the deposits. The consent question has no answer yet.
    expect(wasNotificationConsentAsked()).toBe(false);
    expect(shouldAskConsentAtLogin()).toBe(false);
  });

  it('keeps the login question off when the unsubscribe fails', async () => {
    actor.subscribed = true;
    actor.unsubscribe_deposit_notifications.mockRejectedValue(new Error('offline'));
    renderSection();
    await expectSwitch('on');
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(errorNotification).toHaveBeenCalledTimes(1));
    await expectSwitch('on');
    expect(shouldAskConsentAtLogin()).toBe(false);
  });

  it('asks again and turns on after a refusal at login', async () => {
    markNotificationConsentAsked();
    setDepositNotificationsTurnedOff(true);
    renderSection();
    fireEvent.click(await findSwitch());

    expect(auth.requestNotificationConsent).toHaveBeenCalledTimes(1);
    await expectSwitch('on');
    expect(areDepositNotificationsTurnedOff()).toBe(false);
  });

  it('shows off when the user is subscribed and the consent is missing', async () => {
    actor.subscribed = true;
    auth.isNotificationConsentGranted.mockResolvedValue(false);
    renderSection();

    await expectSwitch('off');
  });

  it('shows the backend state when the consent status fails', async () => {
    actor.subscribed = true;
    auth.isNotificationConsentGranted.mockRejectedValue(new Error('no such method'));
    renderSection();

    await waitFor(() => expect(screen.getByRole('switch').ariaChecked).toBe('true'), {
      timeout: 4_000,
    });
  });

  it('shows the backend state when the consent status fails after the switch turns on', async () => {
    auth.isNotificationConsentGranted.mockResolvedValue(false);
    renderSection();
    await expectSwitch('off');

    auth.isNotificationConsentGranted.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('switch'));
    // The read tries one more time after a second.
    await expectSwitch('on', 4_000);

    fireEvent.click(screen.getByRole('switch'));
    await expectSwitch('off');
    expect(actor.unsubscribe_deposit_notifications).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['declined', infoNotification],
    ['failed', errorNotification],
  ] as const)('stays off when the consent is %s', async (result, notification) => {
    auth.requestNotificationConsent.mockResolvedValue(result);
    renderSection();
    fireEvent.click(await findSwitch());

    await waitFor(() => expect(notification).toHaveBeenCalledTimes(1));
    await expectSwitch('off');
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
  });

  it('tells the user when the consent went to another identity', async () => {
    auth.isNotificationConsentGranted.mockResolvedValue(false);
    renderSection();
    fireEvent.click(await findSwitch());

    await waitFor(() => expect(infoNotification).toHaveBeenCalledTimes(1));
    await expectSwitch('off');
  });

  it('hides when Internet Identity does not support notifications', async () => {
    auth.requestNotificationConsent.mockResolvedValue('unsupported');
    renderSection();
    fireEvent.click(await findSwitch());

    await waitFor(() => expect(screen.queryByText('Notifications')).toBeNull());
    expect(infoNotification).toHaveBeenCalledTimes(1);
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
  });

  it('stays hidden without support when an older consent read ends later', async () => {
    let endRead: (granted: boolean) => void = () => undefined;
    renderSection();
    const element = await findSwitch();
    auth.isNotificationConsentGranted.mockReturnValue(
      new Promise((resolve) => {
        endRead = resolve;
      }),
    );
    returnToTab();
    auth.requestNotificationConsent.mockResolvedValue('unsupported');
    fireEvent.click(element);
    await waitFor(() => expect(screen.queryByText('Notifications')).toBeNull());

    expect(auth.isNotificationConsentGranted).toHaveBeenCalledTimes(2);
    // React Query tells the components in a later task.
    await act(async () => {
      endRead(true);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText('Notifications')).toBeNull();
  });

  it('offers a new sign-in when Internet Identity has no session', async () => {
    auth.isNotificationConsentGranted.mockRejectedValue(new SessionGoneError());
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('reports a full subscriber list', async () => {
    actor.subscribe_deposit_notifications.mockResolvedValue({ TooManySubscribers: { limit: 1n } });
    renderSection();
    fireEvent.click(await findSwitch());

    await waitFor(() =>
      expect(errorNotification).toHaveBeenCalledWith({
        description: expect.stringContaining('no free places'),
      }),
    );
    expect(analytics.event).toHaveBeenCalledWith(AnalyticsEvent.NotificationToggleError, {
      type: 'icp_deposits',
      enabled: 'true',
      source: 'settings',
      reason: 'too_many_subscribers',
    });
    await expectSwitch('off');
  });

  it('does not subscribe an account that replaced the one of the click', async () => {
    renderSection();
    const element = await findSwitch();
    auth.principal = 'bob';
    fireEvent.click(element);

    await waitFor(() => expect(errorNotification).toHaveBeenCalledTimes(1));
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
  });

  it('drops a late consent answer after a newer choice', async () => {
    let answer: (result: ConsentResult) => void = () => undefined;
    auth.requestNotificationConsent.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { unmount } = renderSection();
    fireEvent.click(await findSwitch());
    unmount();

    // Another browser subscribed the user meanwhile.
    actor.subscribed = true;
    renderSection();
    await expectSwitch('on');
    fireEvent.click(screen.getByRole('switch'));
    await expectSwitch('off');

    await act(async () => answer('granted'));
    await expectSwitch('off');
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
    expect(areDepositNotificationsTurnedOff()).toBe(true);
  });

  it('drops a late consent answer after the user turned it off in another tab', async () => {
    let answer: (result: ConsentResult) => void = () => undefined;
    auth.requestNotificationConsent.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderSection();
    fireEvent.click(await findSwitch());

    chooseInOtherTab(true);

    await act(async () => answer('granted'));
    await expectSwitch('off');
    expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
    expect(areDepositNotificationsTurnedOff()).toBe(true);
  });

  it('keeps an opt-out from another tab when the subscribe ends later', async () => {
    let endSubscribe: () => void = () => undefined;
    actor.subscribe_deposit_notifications.mockReturnValue(
      new Promise((resolve) => {
        endSubscribe = () => resolve(statusOf(true));
      }),
    );
    renderSection();
    fireEvent.click(await findSwitch());
    await waitFor(() => expect(actor.subscribe_deposit_notifications).toHaveBeenCalledTimes(1));

    setDepositNotificationsTurnedOff(true);
    endSubscribe();
    await expectSwitch('off');
    expect(areDepositNotificationsTurnedOff()).toBe(true);
  });

  describe('with a change of another tab that runs first', () => {
    let endOtherTab: () => void;
    let request: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      const otherTab = new Promise<void>((resolve) => {
        endOtherTab = resolve;
      });
      // As the browser does: a change waits for the one of the other tab.
      request = vi.fn((_: string, change: () => Promise<unknown>) => otherTab.then(change));
      vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    });

    afterEach(() => vi.unstubAllGlobals());

    it('does not subscribe when the other tab turned it off', async () => {
      renderSection();
      fireEvent.click(await findSwitch());
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

      chooseInOtherTab(true);
      endOtherTab();
      await expectSwitch('off');
      expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
      expect(errorNotification).not.toHaveBeenCalled();
    });

    it('does not subscribe when its own write replaced the opt-out of the other tab', async () => {
      renderSection();
      fireEvent.click(await findSwitch());
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

      chooseInOtherTab(true);
      setDepositNotificationsTurnedOff(false);
      endOtherTab();
      await expectSwitch('off');
      expect(actor.subscribe_deposit_notifications).not.toHaveBeenCalled();
    });

    it('still unsubscribes when the user refused the consent in the other tab', async () => {
      actor.subscribed = true;
      renderSection();
      await expectSwitch('on');
      fireEvent.click(screen.getByRole('switch'));
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

      // A click that changes nothing.
      storage.set('nns-deposit-notifications-choice', 'other-tab');
      endOtherTab();
      await expectSwitch('off');
      expect(actor.unsubscribe_deposit_notifications).toHaveBeenCalledTimes(1);
    });

    it('does not unsubscribe when the other tab turned it on', async () => {
      actor.subscribed = true;
      renderSection();
      await expectSwitch('on');
      fireEvent.click(screen.getByRole('switch'));
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

      chooseInOtherTab(false);
      endOtherTab();
      await expectSwitch('on');
      expect(actor.unsubscribe_deposit_notifications).not.toHaveBeenCalled();
      expect(errorNotification).not.toHaveBeenCalled();
    });

    it('still subscribes when the browser keeps an old opt-out', async () => {
      setDepositNotificationsTurnedOff(true);
      renderSection();
      fireEvent.click(await findSwitch());
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      // As when the storage is full, so the write of the click is lost.
      setDepositNotificationsTurnedOff(true);

      endOtherTab();
      await expectSwitch('on');
      expect(actor.subscribe_deposit_notifications).toHaveBeenCalledTimes(1);
    });

    it('still unsubscribes when the browser refuses to store the choice', async () => {
      actor.subscribed = true;
      renderSection();
      await expectSwitch('on');
      fireEvent.click(screen.getByRole('switch'));
      storage.clear();

      endOtherTab();
      await expectSwitch('off');
      expect(actor.unsubscribe_deposit_notifications).toHaveBeenCalledTimes(1);
    });
  });

  it('reads the consent again when the user returns to the tab', async () => {
    actor.subscribed = true;
    renderSection();
    await expectSwitch('on');

    auth.isNotificationConsentGranted.mockResolvedValue(false);
    returnToTab();
    await expectSwitch('off');
  });

  it('reads the subscription again when the user returns to the tab', async () => {
    actor.subscribed = true;
    renderSection();
    await expectSwitch('on');

    // Another tab turned it off.
    actor.subscribed = false;
    returnToTab();
    await expectSwitch('off');
  });

  it('stays hidden without support when the user returns to the tab or to Settings', async () => {
    auth.requestNotificationConsent.mockResolvedValue('unsupported');
    const { client, unmount } = renderSection();
    fireEvent.click(await findSwitch());
    await waitFor(() => expect(screen.queryByText('Notifications')).toBeNull());

    const reads = auth.isNotificationConsentGranted.mock.calls.length;
    returnToTab();
    expect(auth.isNotificationConsentGranted).toHaveBeenCalledTimes(reads);

    unmount();
    renderSection(client);
    await act(async () => undefined);
    expect(auth.isNotificationConsentGranted).toHaveBeenCalledTimes(reads);
    expect(screen.queryByText('Notifications')).toBeNull();
  });

  it('turns on when the login consent arrives after the section loads', async () => {
    auth.isNotificationConsentGranted.mockResolvedValue(false);
    renderSection();
    await expectSwitch('off');

    auth.isNotificationConsentGranted.mockResolvedValue(true);
    act(() => setLoginConsent({ principal: 'alice', result: 'granted' }));
    await expectSwitch('on');
    expect(infoNotification).not.toHaveBeenCalled();
  });

  it('loads the state again after an error', async () => {
    actor.get_deposit_notifications_status.mockRejectedValue(new Error('offline'));
    renderSection();
    const retry = await screen.findByRole('button', { name: 'Retry' });

    actor.get_deposit_notifications_status.mockImplementation(async () => statusOf(true));
    fireEvent.click(retry);
    await expectSwitch('on');
  });
});
