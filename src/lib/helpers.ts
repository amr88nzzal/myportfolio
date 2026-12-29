// Small shared helpers (language detection, link checks, ticker text)
export type Lang = 'en' | 'ar' | 'de';
export const SUPPORTED_LANGS: Lang[] = ['en', 'ar', 'de'];

// First visit: ?lang=ar|de|en, then the last choice, then the browser language, otherwise English
export function detectInitialLang(): Lang {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    if (fromUrl && (SUPPORTED_LANGS as string[]).includes(fromUrl)) return fromUrl as Lang;
    const saved = localStorage.getItem('lang');
    if (saved && (SUPPORTED_LANGS as string[]).includes(saved)) return saved as Lang;
    const browser = (navigator.language || '').slice(0, 2).toLowerCase();
    if (browser === 'ar' || browser === 'de') return browser as Lang;
  } catch { /* storage or navigator unavailable */ }
  return 'en';
}

// A social link counts only if it points to a real profile (not just the site's home page)
export const isProfileUrl = (url: string) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, '').length > 0;
  } catch {
    return false;
  }
};

export const tickerText: Record<'en' | 'ar' | 'de', string> = {
  en: 'selected works · finance solutions · full-stack developer · erp systems · accounting audits · optimization · leipzig ·',
  ar: 'أعمال مختارة · حلول مالية · مطور Full-Stack · أنظمة ERP · تدقيق محاسبي · تحسين العمليات · لايبزيغ ·',
  de: 'ausgewählte projekte · finanzlösungen · full-stack-entwickler · erp-systeme · buchhaltungsprüfung · optimierung · leipzig ·'
};

/** What the browser can tell about a visit, limited to what the visitor allowed (no cookies, no fingerprinting). */
export function collectVisitInfo(lang: Lang, consent: { visit: boolean; device: boolean; location: boolean }) {
  const info: Record<string, unknown> = { lang, consent: { visit: !!consent.visit, device: !!consent.device, location: !!consent.location } };
  try {
    info.page = location.pathname + location.hash;
    const params = new URLSearchParams(location.search);
    info.utm = ['utm_source', 'utm_medium', 'utm_campaign', 'ref']
      .map((key) => (params.get(key) ? `${key.replace('utm_', '')}=${params.get(key)}` : ''))
      .filter(Boolean)
      .join(' ');
    // Only report other sites; internal navigation is not interesting
    if (document.referrer && new URL(document.referrer).host !== location.host) info.referrer = document.referrer;
    if (consent.device) {
      info.screen = `${screen.width}x${screen.height}`;
      info.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      info.languages = (navigator.languages || [navigator.language]).slice(0, 3).join(', ');
    }
  } catch { /* best effort */ }
  return info;
}
