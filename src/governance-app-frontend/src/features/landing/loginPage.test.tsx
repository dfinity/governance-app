import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import { type ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  flagOn: false,
  prefetchLandingRoute: vi.fn(),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFileRoute: () => (options: object) => ({ options }),
}));

vi.mock('@utils/featureFlags', () => ({ isFeatureFlagEnabled: () => mocks.flagOn }));
vi.mock('@common/queries/routeLoaders', () => ({
  prefetchLandingRoute: mocks.prefetchLandingRoute,
}));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: undefined, canLogin: true, login: vi.fn() }),
}));
vi.mock('@features/analytics/useSignedInProperty', () => ({ useSignedInProperty: vi.fn() }));
vi.mock('@features/analytics/useLoginAnalytics', () => ({ useLoginAnalytics: vi.fn() }));
vi.mock('@features/login/components/LoginStats', () => ({
  LoginStats: ({ variant }: { variant: string }) => <p>{`stats-${variant}`}</p>,
}));
vi.mock('@features/landing/components/LandingProposals', () => ({
  LandingProposals: ({ stats }: { stats: unknown }) => <section>{stats as string}</section>,
}));

const { Route } = await import('@/routes/index');
const { options } = Route as unknown as {
  options: {
    loader: (args: { context: { queryClient: object } }) => void;
    component: ComponentType & { preload?: () => Promise<void> };
  };
};
// The route plugin splits the component into a lazy chunk: load it before the first render.
await options.component.preload?.();
const LoginPage = options.component;

describe('login page with the landingProposals flag', () => {
  beforeEach(() => {
    mocks.flagOn = false;
    mocks.prefetchLandingRoute.mockClear();
  });

  it('keeps the statistics in the hero and loads no proposals when the flag is off', () => {
    options.loader({ context: { queryClient: {} } });
    render(<LoginPage />);

    expect(mocks.prefetchLandingRoute).not.toHaveBeenCalled();
    expect(screen.getByText('stats-hero')).toBeTruthy();
    expect(screen.queryByText('stats-masthead')).toBeNull();
  });

  it('loads the open proposals and moves the statistics into their section when the flag is on', () => {
    mocks.flagOn = true;
    const queryClient = {};

    options.loader({ context: { queryClient } });
    render(<LoginPage />);

    expect(mocks.prefetchLandingRoute).toHaveBeenCalledWith(queryClient);
    expect(screen.getByText('stats-masthead')).toBeTruthy();
    expect(screen.queryByText('stats-hero')).toBeNull();
  });
});
