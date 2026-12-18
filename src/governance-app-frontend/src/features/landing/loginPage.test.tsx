import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import { type ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prefetchLandingRoute: vi.fn(),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFileRoute: () => (options: object) => ({ options }),
}));

vi.mock('@common/queries/routeLoaders', () => ({
  prefetchLandingRoute: mocks.prefetchLandingRoute,
}));
vi.mock('@hooks/useInternetIdentity', () => ({
  useInternetIdentity: () => ({ identity: undefined, canLogin: true, login: vi.fn() }),
}));
vi.mock('@features/analytics/useSignedInProperty', () => ({ useSignedInProperty: vi.fn() }));
vi.mock('@features/analytics/useLoginAnalytics', () => ({ useLoginAnalytics: vi.fn() }));
vi.mock('@features/login/components/LoginStats', () => ({
  LoginStats: () => <p>stats</p>,
}));
vi.mock('@features/landing/components/LandingProposals', () => ({
  LandingProposals: ({ stats }: { stats: unknown }) => (
    <section aria-label="proposals">{stats as string}</section>
  ),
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

describe('login page', () => {
  it('loads the open proposals and shows the statistics in their section', () => {
    const queryClient = {};

    options.loader({ context: { queryClient } });
    render(<LoginPage />);

    expect(mocks.prefetchLandingRoute).toHaveBeenCalledWith(queryClient);
    expect(screen.getByRole('region', { name: 'proposals' }).textContent).toBe('stats');
    expect(screen.getAllByText('stats')).toHaveLength(1);
  });
});
