// Visitor privacy choices. Stored in localStorage only (this site sets no cookies of its own).
// Raise CONSENT_VERSION when the categories change, so visitors are asked again.

export const CONSENT_VERSION = 1;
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
  savedAt: string;
}

export type ConsentChoices = Pick<Consent, 'visit' | 'device' | 'location'>;

/** Device and location details only make sense on top of the visit notice. */
export function normalizeConsent(choices: ConsentChoices): ConsentChoices {
  const visit = !!choices.visit;
  return { visit, device: visit && !!choices.device, location: visit && !!choices.location };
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
