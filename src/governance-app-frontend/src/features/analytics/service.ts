import type { PlausibleEventOptions, PlausibleRequestPayload } from '@plausible-analytics/tracker';
import { init, track } from '@plausible-analytics/tracker';

import { PLAUSIBLE_DOMAIN_URL } from '@constants/externalServices';
import { IS_LOCAL } from '@constants/extra';

import { AnalyticsEvent } from './events';
import {
  addCampaignParams,
  addRedirectTarget,
  getCampaignParams,
  groupProposalPages,
  removeUrlParams,
} from './transformRequest';

class AnalyticsService {
  private isInitialized = false;
  private hasSentPageview = false;
  // Events from before the first pageview: from an effect of a child of the layout that starts
  // the tracker, or from a page that loads in a background tab.
  private pendingEvents: { name: string; options: PlausibleEventOptions }[] = [];
  private properties: Record<string, string> = {};
  // Read when the module loads, before a router redirect can drop the query.
  private landingCampaign = getCampaignParams(window.location.search);
  private lastPageviewPath?: string;
  private isWaitingForVisibility = false;
  private isReportingWebVitals = false;

  init(): void {
    // Local builds can run on a LAN address, which the tracker does not treat as localhost.
    if (this.isInitialized || !PLAUSIBLE_DOMAIN_URL || IS_LOCAL) return;

    init({
      // Required Your site's domain, as declared by you in Plausible's settings.
      domain: PLAUSIBLE_DOMAIN_URL,
      // Track outbound links clicks
      outboundLinks: true,
      // The tracker captures only `pushState`, but a router redirect uses `replaceState`.
      // `pageview()` runs after each router navigation instead.
      autoCapturePageviews: false,
      // https://plausible.io/docs/hash-based-routing
      hashBasedRouting: false,
      captureOnLocalhost: false,
      customProperties: () => this.properties,
      transformRequest: (payload) => this.transformRequest(payload),
    });

    // A page restored from the back/forward cache is a new pageview.
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      this.lastPageviewPath = undefined;
      this.pageview();
    });

    this.isInitialized = true;
    this.pageview();
  }

  /**
   * Sends a pageview, unless the last pageview has the same path.
   * A change of the query only, for example to open a modal, is not a new pageview.
   */
  pageview(): void {
    if (!this.isInitialized) return;

    // A prerendered page or a page in a background tab waits until the user sees it.
    if (document.visibilityState === 'hidden') {
      if (this.isWaitingForVisibility) return;
      this.isWaitingForVisibility = true;
      document.addEventListener(
        'visibilitychange',
        () => {
          this.isWaitingForVisibility = false;
          this.pageview();
        },
        { once: true },
      );
      return;
    }

    if (window.location.pathname === this.lastPageviewPath) return;
    this.lastPageviewPath = window.location.pathname;

    this.track('pageview');
    this.hasSentPageview = true;
    for (const { name, options } of this.pendingEvents.splice(0)) this.track(name, options);
    // After the pageview, so that a web vital never opens a visit.
    this.startWebVitals();
  }

  /**
   * Track a custom event
   * @param name - Event name
   * @param props - Optional event properties
   * @param options - Optional tracking options (e.g., custom url, revenue)
   */
  event(
    event: AnalyticsEvent,
    props?: Record<string, string>,
    options?: Omit<PlausibleEventOptions, 'props'>,
  ): void {
    const trackOptions = { props, ...options };
    if (!this.hasSentPageview) {
      // Local builds never initialize the tracker.
      if (PLAUSIBLE_DOMAIN_URL && !IS_LOCAL) {
        // The page can change before the event goes, for example to sign-in after a session expiry.
        const url = trackOptions.url ?? window.location.href;
        this.pendingEvents.push({ name: event, options: { ...trackOptions, url } });
      }
      return;
    }

    this.track(event as string, trackOptions);
  }

  /**
   * Sets properties that Plausible adds to every later event, pageviews included.
   * @param properties - Properties to add or replace
   */
  setProperties(properties: Record<string, string>): void {
    this.properties = { ...this.properties, ...properties };
  }

  /**
   * Removes properties that `setProperties` added.
   * @param keys - Properties to remove
   */
  removeProperties(keys: string[]): void {
    this.properties = Object.fromEntries(
      Object.entries(this.properties).filter(([key]) => !keys.includes(key)),
    );
  }

  get initialized(): boolean {
    return this.isInitialized;
  }

  private track(name: string, options: PlausibleEventOptions = {}): void {
    try {
      track(name, options);
    } catch {
      // Tracking must never break the app.
    }
  }

  private startWebVitals(): void {
    if (this.isReportingWebVitals) return;
    this.isReportingWebVitals = true;
    // A navigation can end while the module loads.
    const landingPath = window.location.pathname;

    import('./webVitals')
      .then(({ reportWebVitals }) =>
        reportWebVitals(landingPath, (props) =>
          this.event(AnalyticsEvent.WebVital, props, {
            interactive: false,
            // The page URL can hold an ID in the path or the query.
            url: `${window.location.origin}${props.route}`,
          }),
        ),
      )
      .catch(() => {
        // Tracking must never break the app.
      });
  }

  private transformRequest(payload: PlausibleRequestPayload): PlausibleRequestPayload {
    // A referrer from the same site is a full URL. The first pageview already set the source.
    if (payload.n === AnalyticsEvent.WebVital) return { ...payload, r: null };

    // The tracker sends `engagement` without this hook, but with the URL and the properties
    // that this hook returned for the last pageview.
    // Before `removeUrlParams`, which drops the `redirect` query.
    const cleanPayload = groupProposalPages(removeUrlParams(addRedirectTarget(payload)));
    if (cleanPayload.n !== 'pageview') return cleanPayload;

    // The first pageview of a visit sets its source.
    const campaign = this.landingCampaign;
    this.landingCampaign = [];
    return addCampaignParams(cleanPayload, campaign);
  }
}

export const analytics = new AnalyticsService();
