import { ComponentProps, ReactNode } from 'react';

import { NewFeatureModal } from '@features/onboarding/NewFeatureModal';
import { WelcomeModal } from '@features/onboarding/WelcomeModal';

import { BottomNav } from '@components/navigation/BottomNav';
import { MobileHeader } from '@components/navigation/MobileHeader';
import { Sidebar } from '@components/navigation/Sidebar';
import { useHidesBottomNav } from '@hooks/useHidesBottomNav';
import { cn } from '@utils/shadcn';

type AppFrameProps = ComponentProps<'div'> & {
  /** Marks the navigation item of this path, for a frame that renders before its route. */
  activeHref?: string;
  /** `reader`: a signed-out visitor on a public page. */
  variant?: 'app' | 'reader';
};

/** The sidebar, the bottom navigation, and the main area of the signed-in app. */
export const AppFrame = ({ children, activeHref, variant = 'app', ...props }: AppFrameProps) => {
  const hidesBottomNav = useHidesBottomNav();

  return (
    <div
      className="standalone:min-h-screen lg:standalone:h-screen relative z-10 flex min-h-dvh w-full lg:h-dvh"
      {...props}
    >
      {/* Backdrop for the status bar, which overlays the page in the Home Screen web app. */}
      <div
        aria-hidden={true}
        className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[env(safe-area-inset-top)] bg-background/95 backdrop-blur-sm"
      />
      <Sidebar activeHref={activeHref} variant={variant} />
      {/* Below `lg` the document scrolls, so mobile browsers can collapse their toolbars. */}
      <div className="relative flex w-full flex-col lg:h-full lg:overflow-hidden">
        <main
          className={cn(
            'relative flex-1 overflow-x-clip bg-main-content px-4 pt-[calc(2rem+env(safe-area-inset-top))] pb-[calc(var(--bottom-nav-space)+1rem)] lg:overflow-y-auto lg:overscroll-y-contain lg:px-8 lg:pt-8 lg:pb-8',
            (hidesBottomNav || variant === 'reader') && '[--bottom-nav-space:0px]',
          )}
        >
          <div className="mx-auto min-h-full w-full max-w-295">
            {/* A reader has its own top bar and no command palette. */}
            {variant === 'app' && <MobileHeader />}
            {children}
          </div>
        </main>
        {variant === 'app' && <BottomNav activeHref={activeHref} />}
      </div>
    </div>
  );
};

/**
 * The layout of the `_auth` routes. A signed-out reader of a public page gets no onboarding
 * dialogs: they start at the login, without a remount of the page.
 */
export const MainLayout = ({
  children,
  variant = 'app',
}: {
  children: ReactNode;
  variant?: 'app' | 'reader';
}) => (
  <AppFrame data-testid="main-layout" variant={variant}>
    {variant === 'app' && <WelcomeModal />}
    {variant === 'app' && <NewFeatureModal />}
    {children}
  </AppFrame>
);
