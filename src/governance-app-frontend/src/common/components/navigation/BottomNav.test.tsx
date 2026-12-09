import '@/i18n/config';

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdvancedFeature } from '@typings/advancedFeatures';

import { BottomNav } from './BottomNav';

const mocks = vi.hoisted(() => ({ features: {} as Record<string, boolean> }));

vi.mock('@hooks/useAdvancedFeatures', () => ({
  useAdvancedFeatures: () => ({ features: mocks.features }),
}));

const renderAt = async (path: string, activeHref?: string) => {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <BottomNav activeHref={activeHref} />
      </>
    ),
  });
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '$',
    component: () => <p>page</p>,
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/detail',
    staticData: { hidesBottomNav: true },
    component: () => <p>detail</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute, detailRoute]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  render(<RouterProvider router={router as never} />);
  await waitFor(() => expect(screen.getByText(/^(page|detail)$/)).toBeTruthy());
};

const getLens = () =>
  screen.getByRole('navigation').querySelector<HTMLElement>('span[aria-hidden="true"]');

/** The lens width for `count` tabs, in the form that jsdom gives back for a `calc()` value. */
const lensWidth = (count: number) => {
  const probe = document.createElement('span');
  probe.style.width = `calc((100% - 0.5rem) / ${count})`;
  return probe.style.width;
};

const isActive = (name: string) =>
  screen.getByRole('link', { name }).classList.contains('text-primary');

describe('BottomNav', () => {
  afterEach(() => {
    mocks.features = {};
  });

  it('shows on a page without the hidesBottomNav flag', async () => {
    await renderAt('/page');

    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(getLens()).toBeNull();
  });

  it('does not show on a page with the hidesBottomNav flag', async () => {
    await renderAt('/detail');

    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('puts the lens on the tab of a nested page', async () => {
    await renderAt('/voting/proposals/144845');

    expect(getLens()?.style.translate).toBe('200% 0');
    expect(getLens()?.style.width).toBe(lensWidth(4));
    expect(isActive('Vote for proposals')).toBe(true);
    expect(isActive('Dashboard')).toBe(false);
  });

  it('puts the lens on the tab of activeHref, not on the tab of the path', async () => {
    await renderAt('/voting', '/settings');

    expect(getLens()?.style.translate).toBe('300% 0');
    expect(isActive('Settings')).toBe(true);
    expect(isActive('Vote for proposals')).toBe(false);
  });

  it('adds the Accounts tab when the accounts area is on', async () => {
    mocks.features = { [AdvancedFeature.Subaccounts]: true };
    await renderAt('/accounts/main');

    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(getLens()?.style.translate).toBe('100% 0');
    expect(getLens()?.style.width).toBe(lensWidth(5));
    expect(isActive('ICP accounts')).toBe(true);
  });
});
