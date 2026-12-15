// Visitor privacy choices. Stored in localStorage only (this site sets no cookies of its own).
// Raise CONSENT_VERSION when the categories change, so visitors are asked again.

export const CONSENT_VERSION = 2;
const STORAGE_KEY = 'privacy_consent';
export const OPEN_PRIVACY_SETTINGS_EVENT = 'open-privacy-settings';

export interface Consent {
  version: number;
  /** Tell the site owner that someone visited (time, page, site language, referrer). */
  visit: boolean;
  /** Add device type, OS, browser, screen size, timezone and browser languages. */
  device: boolean;
  /** Add approximate location (country/city) and IP address. */
  location: boolean;
  /** Cloudflare Web Analytics: cookieless, aggregated page views and load times. */
  analytics: boolean;
  savedAt: string;
}

export type ConsentChoices = Pick<Consent, 'visit' | 'device' | 'location' | 'analytics'>;

export const NO_CONSENT: ConsentChoices = { visit: false, device: false, location: false, analytics: false };
export const FULL_CONSENT: ConsentChoices = { visit: true, device: true, location: true, analytics: true };

/** Device and location details only make sense on top of the visit notice. */
export function normalizeConsent(choices: ConsentChoices): ConsentChoices {
  const visit = !!choices.visit;
  return { visit, device: visit && !!choices.device, location: visit && !!choices.location, analytics: !!choices.analytics };
}

export function readConsent(): Consent | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (parsed && parsed.version === CONSENT_VERSION) return { ...parsed, ...normalizeConsent(parsed) };
  } catch { /* storage unavailable or corrupted */ }
  return null;
}

export function saveConsent(choices: ConsentChoices): Consent {
  const consent: Consent = { version: CONSENT_VERSION, ...normalizeConsent(choices), savedAt: new Date().toISOString() };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(consent)); } catch { /* private mode */ }
  return consent;
}

export function openPrivacySettings(): void {
  window.dispatchEvent(new Event(OPEN_PRIVACY_SETTINGS_EVENT));
}

// Cloudflare Web Analytics site token. It is public by design (it appears in every page that loads the beacon).
// Automatic injection must be OFF in the Cloudflare dashboard, otherwise the beacon loads before consent.
export const CF_ANALYTICS_TOKEN = '4c5c5bd6367e4c0989449c0b2afac0dc';

/** Loads the Cloudflare Web Analytics beacon once, only after the visitor allowed it. */
export function loadCloudflareAnalytics(token: string = CF_ANALYTICS_TOKEN): void {
  if (!token || document.querySelector('script[data-cf-beacon]')) return;
  const script = document.createElement('script');
  script.defer = true;
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token, spa: true }));
  document.head.appendChild(script);
}
