import { nonNullish } from '@dfinity/utils';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useLoginAnalytics } from '@features/analytics/useLoginAnalytics';
import { useSignedInProperty } from '@features/analytics/useSignedInProperty';
import { LandingProposals } from '@features/landing/components/LandingProposals';
import { AnimatedGovernanceLogo } from '@features/login/components/AnimatedGovernanceLogo';
import { LoginRestart } from '@features/login/components/LoginRestart';
import { LoginStats } from '@features/login/components/LoginStats';

import { Button } from '@components/button';
import { NnsWordmark } from '@components/icons/NnsWordmark';
import { FeatureFlag } from '@constants/featureFlags';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { isFeatureFlagEnabled } from '@utils/featureFlags';
import { isSafeInternalRedirect } from '@utils/router';
import { cn } from '@utils/shadcn';
import { ensureInitialized } from '@common/auth/internetIdentity';
import { prefetchLandingRoute } from '@common/queries/routeLoaders';

import i18n from '@/i18n/config';

type LoginSearch = {
  redirect?: string;
};

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => {
    return {
      // Only accept same-origin internal paths to prevent open-redirect abuse.
      redirect: isSafeInternalRedirect(search.redirect) ? search.redirect : undefined,
    };
  },
  beforeLoad: async ({ search }) => {
    const identity = await ensureInitialized();

    if (nonNullish(identity)) {
      throw redirect({ to: search.redirect ?? '/dashboard', replace: true });
    }
  },
  loader: ({ context }) => {
    if (!isFeatureFlagEnabled(FeatureFlag.LandingProposals)) return;

    prefetchLandingRoute(context.queryClient);
  },
  staleTime: Infinity,
  component: LoginPage,
  head: () => {
    const title = i18n.t(($) => $.common.head.login.title);
    const description = i18n.t(($) => $.common.head.login.description);

    return {
      meta: [{ title }, { name: 'description', content: description }],
    };
  },
});

function LoginPage() {
  const { identity, canLogin, login, isLoggingIn, isFinishingLogin } = useInternetIdentity();
  const { t } = useTranslation();

  useSignedInProperty();
  useLoginAnalytics();

  const [isVideoReady, setIsVideoReady] = useState(false);
  const baseVideoRef = useRef<HTMLVideoElement>(null);
  const coreVideoRef = useRef<HTMLVideoElement>(null);
  // The open proposals move the statistics from the hero into the proposals section.
  const showProposals = isFeatureFlagEnabled(FeatureFlag.LandingProposals);
  // With the proposals, the hero is shorter, so the art is smaller and moves to the right.
  const artPosition = showProposals
    ? 'md:translate-x-1/3 xl:translate-x-[64%] 2xl:translate-x-[80%] 3xl:translate-x-3/4'
    : 'md:translate-x-1/3 md:-translate-y-12 xl:translate-x-1/2 2xl:translate-x-2/3 3xl:translate-x-3/4';
  const artHeight = showProposals
    ? 'max-h-[720px] md:max-h-[min(798px,calc(100svh-16rem))]'
    : 'max-h-[720px] md:max-h-[798px]';

  // Keep the two background video layers loosely in sync without per-frame seeking.
  // Skipped entirely when the user prefers reduced motion (the videos are hidden then).
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const base = baseVideoRef.current;
    const core = coreVideoRef.current;
    if (!base || !core) return;

    const syncInterval = window.setInterval(() => {
      // Wait until both layers have enough data to read/seek without throwing.
      if (base.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      if (core.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      if (Math.abs(core.currentTime - base.currentTime) > 0.2) {
        core.currentTime = base.currentTime;
      }
    }, 400);

    return () => window.clearInterval(syncInterval);
  }, []);

  return (
    <>
      <div className="login-page relative isolate min-h-dvh w-full font-sans text-foreground">
        {/* Loading Overlay */}
        {(isLoggingIn || nonNullish(identity)) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
            <div className="flex flex-col items-center gap-6">
              <div
                className="flex flex-col items-center gap-6 text-foreground"
                role="status"
                aria-live="polite"
              >
                <AnimatedGovernanceLogo />
                <p className="text-lg font-medium">{t(($) => $.login.authenticating)}</p>
              </div>
              {isLoggingIn && <LoginRestart onRestart={login} isFinishing={isFinishingLogin} />}
            </div>
          </div>
        )}

        {/* Hero */}
        <div className={cn('relative isolate', showProposals && 'md:min-h-[calc(100svh-16rem)]')}>
          {/* Background */}
          <div className="absolute inset-0 z-0 overflow-hidden" data-testid="video-background">
            <div className="absolute inset-0 bg-background" />
            <div
              className={cn(
                'flex h-full w-full items-center 3xl:mx-auto 3xl:max-w-[2000px]',
                // The art fades out above the proposals, so the hero has no hard bottom edge.
                showProposals &&
                  'max-md:[mask-image:linear-gradient(to_bottom,#000_62%,transparent_96%)]',
              )}
            >
              {/* Static image for users with reduced motion preference */}
              <img
                src="/core-bg.webp"
                alt=""
                className={cn(
                  'login-vfx-base relative hidden w-fit scale-125 object-cover motion-reduce:block md:scale-100',
                  artPosition,
                  artHeight,
                )}
                aria-hidden={true}
              />
              {/* Video background - two layered copies, hidden when reduced motion is preferred */}
              <div
                className={cn(
                  'relative w-fit scale-125 transition-opacity duration-1000 ease-in motion-reduce:hidden md:scale-100',
                  artPosition,
                  isVideoReady ? 'opacity-100' : 'opacity-0',
                )}
              >
                {/* Base: inked-on-parchment treatment with feathered edges. */}
                <video
                  ref={baseVideoRef}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  onCanPlayThrough={() => setIsVideoReady(true)}
                  className={cn('login-vfx-base block w-fit object-cover', artHeight)}
                  aria-hidden={true}
                >
                  <source src="/core-bg-original.webm" type="video/webm" />
                  <source src="/core-bg-original.mp4" type="video/mp4" />
                </video>
                {/* Core: original colors revealed in a soft radial center. */}
                <video
                  ref={coreVideoRef}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  className="login-vfx-core absolute inset-0 size-full object-cover"
                  aria-hidden={true}
                >
                  <source src="/core-bg-original.webm" type="video/webm" />
                  <source src="/core-bg-original.mp4" type="video/mp4" />
                </video>
              </div>
            </div>
            <div className="absolute inset-0 bg-background/35 dark:bg-background/5" />
            <div className="icp-grid-paper-overlay [--icp-grid-line:rgba(26,26,26,0.04)] dark:[--icp-grid-line:rgba(240,235,224,0.05)]" />
          </div>

          {/* Mobile overlay - behind content, above background */}
          <div
            className={cn(
              'absolute inset-0 z-[1] md:hidden',
              showProposals ? 'bg-background/55' : 'bg-background/20',
            )}
          />

          {/* Content */}
          <div
            className={cn(
              'relative z-10 flex w-full flex-col justify-between px-4 pt-[calc(2.5rem+env(safe-area-inset-top))] 3xl:mx-auto 3xl:max-w-[2000px] sm:px-12 sm:pt-12',
              showProposals
                ? 'pb-8 md:min-h-[calc(100svh-16rem)] md:pb-9'
                : 'min-h-dvh pb-[calc(2.5rem+env(safe-area-inset-bottom))] sm:pb-12',
            )}
          >
            {/* Header Section */}
            <div
              className={cn(
                'relative flex flex-col gap-6 md:gap-0',
                showProposals ? 'md:mb-8' : 'md:mb-12',
              )}
            >
              <div className="relative flex items-start justify-between gap-4">
                <div className="flex w-fit min-w-0 items-center gap-4">
                  <img
                    src="/infinity-mark.png"
                    alt=""
                    aria-hidden={true}
                    className="h-7 w-auto shrink-0 lg:h-8"
                  />
                  <NnsWordmark className="h-[1.625rem] w-auto min-w-0 shrink text-foreground lg:h-7" />
                </div>
              </div>
              <h1
                className={cn(
                  'animate-fade-up text-hero-responsive mt-4 mb-6 max-w-xl font-serif font-normal tracking-tight wrap-anywhere md:mb-0 md:max-w-3xl 2xl:max-w-4xl',
                  showProposals ? 'text-balance md:mt-10' : 'md:mt-12 2xl:mt-30',
                )}
              >
                <Trans
                  i18nKey={($) => $.login.headerTitle}
                  components={{ em: <em className="text-primary italic" /> }}
                />
              </h1>
            </div>

            <div className="@container flex flex-1 flex-col gap-6 md:flex-col md:items-stretch md:gap-8">
              {/* Stats Section (Desktop: Bottom / Mobile: Below Title) */}
              {!showProposals && (
                <LoginStats
                  variant="hero"
                  className="animate-fade-up animate-delay-400 order-1 mt-auto mb-4 md:order-2 md:mb-6"
                />
              )}

              {/* Login Card Section  */}
              <div className="animate-fade-up animate-delay-200 order-2 flex w-full flex-col gap-6 rounded-[6px] border border-border bg-card/95 p-5 text-card-foreground sm:p-7 md:order-1 md:my-auto md:max-w-lg md:min-w-[min(var(--container-lg),100%)]">
                <p className="login-card-responsive font-light text-pretty wrap-anywhere">
                  {t(($) => $.login.accessText)}
                </p>

                <div className="flex flex-col gap-4">
                  <Button
                    onClick={login}
                    disabled={!canLogin}
                    className="w-full text-base"
                    variant="default"
                    size="xxl"
                    data-testid="login-btn"
                  >
                    <img src="/icp-logo.svg" alt="" aria-hidden={true} />
                    {t(($) => $.login.loginWithII)}
                  </Button>

                  <a
                    href="https://nns.ic0.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-sm tracking-wide text-muted-foreground transition-colors hover:text-foreground hover:underline md:text-base"
                  >
                    <span>{t(($) => $.login.legacyNnsDapp)}</span>
                    <span aria-hidden={true}>↗</span>
                    <span className="sr-only">{t(($) => $.common.opensInNewTab)}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {showProposals && <LandingProposals stats={<LoginStats variant="masthead" />} />}
      </div>
    </>
  );
}
