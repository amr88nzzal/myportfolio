import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { Lang } from '../lib/helpers';
import { type Consent, type ConsentChoices, FULL_CONSENT, NO_CONSENT, OPEN_PRIVACY_SETTINGS_EVENT, normalizeConsent, readConsent, saveConsent } from '../lib/consent';

type Text = Record<Lang, string>;
const t = {
  title: { en: 'Your privacy', ar: 'خصوصيتك', de: 'Ihre Privatsphäre' },
  intro: {
    en: 'This site sets no tracking or advertising cookies. You decide what, if anything, the site owner is told about your visit. You can change this at any time via "Privacy settings" at the bottom of the page.',
    ar: 'لا يستخدم هذا الموقع أي كوكيز للتتبع أو الإعلانات. أنت تقرر ما الذي يُبلَّغ به صاحب الموقع عن زيارتك، إن وُجد. يمكنك تغيير اختيارك في أي وقت من «إعدادات الخصوصية» أسفل الصفحة.',
    de: 'Diese Website setzt keine Tracking- oder Werbe-Cookies. Sie entscheiden, was der Betreiber über Ihren Besuch erfährt. Sie können dies jederzeit über „Datenschutz-Einstellungen“ unten auf der Seite ändern.'
  },
  acceptAll: { en: 'Allow all', ar: 'السماح بالكل', de: 'Alle erlauben' },
  necessaryOnly: { en: 'Necessary only', ar: 'الضروري فقط', de: 'Nur notwendige' },
  customize: { en: 'Choose', ar: 'تخصيص', de: 'Auswählen' },
  save: { en: 'Save my choices', ar: 'حفظ اختياراتي', de: 'Auswahl speichern' },
  close: { en: 'Close', ar: 'إغلاق', de: 'Schließen' },
  alwaysOn: { en: 'Always on', ar: 'مفعّل دائماً', de: 'Immer aktiv' },
  needsVisit: { en: 'Requires "Visit notification"', ar: 'يتطلب تفعيل «إشعار الزيارة»', de: 'Erfordert „Besuchsbenachrichtigung“' },
  footnote: {
    en: 'Messages you send through the contact form are stored on this server and forwarded to the owner (Telegram/e-mail) only to answer you. Hosting and protection by Cloudflare, which may set a strictly necessary security cookie. Fonts are served from this server (no Google request).',
    ar: 'الرسائل التي ترسلها عبر نموذج التواصل تُحفظ على هذا الخادم وتُحوَّل إلى صاحب الموقع (تلغرام/بريد) فقط للرد عليك. الاستضافة والحماية عبر Cloudflare، وقد تضع كوكيز أمان ضرورية فقط. الخطوط تُحمَّل من هذا الخادم (دون طلب إلى Google).',
    de: 'Nachrichten aus dem Kontaktformular werden auf diesem Server gespeichert und nur zur Beantwortung an den Betreiber weitergeleitet (Telegram/E-Mail). Hosting und Schutz durch Cloudflare, das ggf. ein technisch notwendiges Sicherheits-Cookie setzt. Schriften werden von diesem Server geladen (keine Google-Anfrage).'
  },
} satisfies Record<string, Text>;

const categories: Array<{ key: 'necessary' | keyof ConsentChoices; title: Text; body: Text }> = [
  {
    key: 'necessary',
    title: { en: 'Necessary', ar: 'ضروري', de: 'Notwendig' },
    body: {
      en: 'Remembers your language, dark mode and these privacy choices in your browser\'s local storage. Nothing is sent to anyone.',
      ar: 'يحفظ اللغة والوضع الداكن واختيارات الخصوصية هذه في التخزين المحلي لمتصفحك. لا يُرسل شيء لأحد.',
      de: 'Speichert Sprache, Dunkelmodus und diese Datenschutz-Auswahl im lokalen Speicher Ihres Browsers. Es wird nichts übertragen.'
    }
  },
  {
    key: 'visit',
    title: { en: 'Visit notification', ar: 'إشعار الزيارة', de: 'Besuchsbenachrichtigung' },
    body: {
      en: 'Tells the owner that someone visited: time, page, site language and the website you came from.',
      ar: 'يُعلم صاحب الموقع بوجود زيارة: الوقت، والصفحة، ولغة الموقع، والموقع الذي أتيت منه.',
      de: 'Informiert den Betreiber über einen Besuch: Zeit, Seite, Sprache und die Website, von der Sie kamen.'
    }
  },
  {
    key: 'device',
    title: { en: 'Device details', ar: 'تفاصيل الجهاز', de: 'Gerätedetails' },
    body: {
      en: 'Adds device type, operating system, browser, screen size, timezone and browser languages.',
      ar: 'يضيف نوع الجهاز، ونظام التشغيل، والمتصفح، وحجم الشاشة، والمنطقة الزمنية، ولغات المتصفح.',
      de: 'Ergänzt Gerätetyp, Betriebssystem, Browser, Bildschirmgröße, Zeitzone und Browsersprachen.'
    }
  },
  {
    key: 'location',
    title: { en: 'Approximate location and IP', ar: 'الموقع التقريبي وعنوان IP', de: 'Ungefährer Standort und IP' },
    body: {
      en: 'Adds your country and city (estimated from your IP address by Cloudflare) and the IP address itself.',
      ar: 'يضيف البلد والمدينة (تقدّرهما Cloudflare من عنوان IP) وعنوان IP نفسه.',
      de: 'Ergänzt Land und Stadt (von Cloudflare aus der IP-Adresse geschätzt) sowie die IP-Adresse selbst.'
    }
  },
  {
    key: 'analytics',
    title: { en: 'Website statistics (Cloudflare Web Analytics)', ar: 'إحصاءات الموقع (Cloudflare Web Analytics)', de: 'Website-Statistik (Cloudflare Web Analytics)' },
    body: {
      en: 'Counts page views and measures loading speed, in aggregate and without cookies or a personal profile. Loads a script from Cloudflare (USA, EU-US Data Privacy Framework).',
      ar: 'يحصي مشاهدات الصفحات ويقيس سرعة التحميل بشكل إجمالي، دون كوكيز ودون إنشاء ملف شخصي. يُحمِّل سكربتاً من Cloudflare (الولايات المتحدة، ضمن إطار خصوصية البيانات بين الاتحاد الأوروبي وأمريكا).',
      de: 'Zählt Seitenaufrufe und misst Ladezeiten, aggregiert und ohne Cookies oder persönliches Profil. Lädt ein Skript von Cloudflare (USA, EU-US Data Privacy Framework).'
    }
  },
];

interface PrivacyConsentProps {
  lang: Lang;
  textDirection: 'rtl' | 'ltr';
  onChange: (consent: Consent) => void;
}

export default function PrivacyConsent({ lang, textDirection, onChange }: PrivacyConsentProps) {
  const [showBanner, setShowBanner] = useState(() => readConsent() === null);
  const [showSettings, setShowSettings] = useState(false);
  const [choices, setChoices] = useState<ConsentChoices>(() => readConsent() ?? NO_CONSENT);

  useEffect(() => {
    const open = () => {
      setChoices(readConsent() ?? NO_CONSENT);
      setShowSettings(true);
    };
    window.addEventListener(OPEN_PRIVACY_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_PRIVACY_SETTINGS_EVENT, open);
  }, []);

  useEffect(() => {
    if (!showSettings) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowSettings(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showSettings]);

  const commit = (next: ConsentChoices) => {
    const saved = saveConsent(next);
    setChoices(saved);
    setShowBanner(false);
    setShowSettings(false);
    onChange(saved);
  };

  const btn = 'px-4 py-2.5 min-h-[44px] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors';
  const primary = `${btn} bg-amber-600 hover:bg-amber-700 text-white`;
  const secondary = `${btn} border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800`;

  return (
    <>
      {showBanner && !showSettings && (
        <div role="region" aria-label={t.title[lang]} dir={textDirection}
          className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:end-6 sm:max-w-md z-[60] bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-5 print:hidden">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck size={18} className="text-amber-600" aria-hidden="true" />
            <h2 className="text-sm font-bold">{t.title[lang]}</h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300">{t.intro[lang]}</p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" className={primary} onClick={() => commit(FULL_CONSENT)}>{t.acceptAll[lang]}</button>
            <button type="button" className={secondary} onClick={() => commit(NO_CONSENT)}>{t.necessaryOnly[lang]}</button>
            <button type="button" className={secondary} onClick={() => setShowSettings(true)}>{t.customize[lang]}</button>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center p-4 print:hidden" onClick={() => setShowSettings(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="privacy-title" dir={textDirection} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#111A2E] rounded-xl shadow-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={20} className="text-amber-600" aria-hidden="true" />
                <h2 id="privacy-title" className="text-base font-bold">{t.title[lang]}</h2>
              </div>
              <button type="button" onClick={() => setShowSettings(false)} aria-label={t.close[lang]} className="p-2 -m-2 text-slate-400 hover:text-slate-900 dark:hover:text-white"><X size={18} /></button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300 mt-2">{t.intro[lang]}</p>

            <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {categories.map(({ key, title, body }) => {
                const isNecessary = key === 'necessary';
                const checked = isNecessary ? true : choices[key];
                const disabled = isNecessary || ((key === 'device' || key === 'location') && !choices.visit);
                const id = `consent-${key}`;
                return (
                  <li key={key} className="py-3 flex gap-3 items-start">
                    <div className="flex-1">
                      <label htmlFor={id} className="text-sm font-semibold">{title[lang]}</label>
                      <p id={`${id}-desc`} className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400 mt-0.5">{body[lang]}</p>
                      {disabled && !isNecessary && <p className="text-[11px] text-amber-700 dark:text-amber-500 mt-1">{t.needsVisit[lang]}</p>}
                    </div>
                    {isNecessary ? (
                      <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap pt-0.5">{t.alwaysOn[lang]}</span>
                    ) : (
                      <input id={id} type="checkbox" role="switch" aria-describedby={`${id}-desc`} checked={checked} disabled={disabled}
                        onChange={(e) => setChoices(normalizeConsent({ ...choices, [key]: e.target.checked }))}
                        className="mt-1 h-5 w-5 accent-amber-600 disabled:opacity-40 cursor-pointer" />
                    )}
                  </li>
                );
              })}
            </ul>

            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400 mt-3">{t.footnote[lang]}</p>

            <div className="flex flex-wrap gap-2 mt-5">
              <button type="button" className={primary} onClick={() => commit(choices)}>{t.save[lang]}</button>
              <button type="button" className={secondary} onClick={() => commit(FULL_CONSENT)}>{t.acceptAll[lang]}</button>
              <button type="button" className={secondary} onClick={() => commit(NO_CONSENT)}>{t.necessaryOnly[lang]}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
