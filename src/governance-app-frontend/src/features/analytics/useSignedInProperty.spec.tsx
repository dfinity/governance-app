import type { Identity } from '@icp-sdk/core/agent';
import { render, renderHook } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';
import { analytics } from '@features/analytics/service';

import { useSignedInProperty } from './useSignedInProperty';

const { auth } = vi.hoisted(() => ({ auth: { identity: undefined as Identity | undefined } }));

vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: auth.identity }),
}));

describe('useSignedInProperty', () => {
  beforeEach(() => {
    auth.identity = undefined;
    vi.spyOn(analytics, 'setProperties').mockClear();
    vi.spyOn(analytics, 'removeProperties').mockClear();
    vi.spyOn(analytics, 'event').mockClear();
  });

  it('updates the property before the effects of the children', () => {
    const Parent = ({ children }: { children: ReactNode }) => {
      useSignedInProperty();
      return children;
    };
    const Child = () => {
      useEffect(() => analytics.event(AnalyticsEvent.NotFound), []);
      return null;
    };

    render(
      <Parent>
        <Child />
      </Parent>,
    );

    const [setOrder] = vi.mocked(analytics.setProperties).mock.invocationCallOrder;
    const [eventOrder] = vi.mocked(analytics.event).mock.invocationCallOrder;
    expect(setOrder).toBeLessThan(eventOrder);
  });

  it('follows the session', () => {
    const hook = renderHook(() => useSignedInProperty());
    expect(analytics.setProperties).toHaveBeenLastCalledWith({ signed_in: 'no' });

    auth.identity = {} as Identity;
    hook.rerender();
    expect(analytics.setProperties).toHaveBeenLastCalledWith({ signed_in: 'yes' });
  });

  it('removes the properties of the session when it ends', () => {
    auth.identity = {} as Identity;
    const hook = renderHook(() => useSignedInProperty());
    expect(analytics.removeProperties).not.toHaveBeenCalled();

    auth.identity = undefined;
    hook.rerender();

    expect(analytics.removeProperties).toHaveBeenCalledExactlyOnceWith(['has_neurons']);
  });
});
