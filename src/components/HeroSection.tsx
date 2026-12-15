import React from 'react';
import { FileDown, Mail, MapPin } from 'lucide-react';
import { translations } from '../i18n';
import type { PortfolioData } from '../types';
import { type Lang } from '../lib/helpers';
import LedgerPattern from './LedgerPattern';

interface HeroSectionProps {
  lang: Lang;
  portfolio: PortfolioData;
  setShowCvModal: (value: any) => void;
}

const LEDGER_TITLE = { en: 'Trial balance', ar: 'ميزان المراجعة', de: 'Probebilanz' };
const LEDGER_TOTAL = { en: 'Accountant × Developer', ar: 'محاسب × مبرمج', de: 'Buchhalter × Entwickler' };
const LEDGER_NOTE = { en: 'Debit = Credit ✓', ar: 'مدين = دائن ✓', de: 'Soll = Haben ✓' };
const OPEN_TO_WORK = { en: 'Open to new roles', ar: 'متاح لفرص جديدة', de: 'Offen für neue Rollen' };

export default function HeroSection({ lang, portfolio, setShowCvModal }: HeroSectionProps) {
  const t = translations[lang];
  const rows = [
    { code: '101', label: t.metric1Lbl, value: t.metric1Val },
    { code: '205', label: t.metric2Lbl, value: t.metric2Val },
    { code: '310', label: t.metric3Lbl, value: t.metric3Val },
  ];

  return (
    <section id="about" className="relative overflow-hidden bg-brand-900 dark:bg-brand-950 text-white">
      <LedgerPattern className="text-white" />
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-gold">
            <MapPin size={14} />
            <span>{portfolio.contact.location[lang]}</span>
          </p>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight leading-[1.15] text-wrap-balance">
            {t.heroHeading}
          </h1>

          <p className="text-sm sm:text-base text-white/80 leading-relaxed max-w-2xl text-start">
            {portfolio.summary[lang]}
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <a href="#contact" className="px-6 py-3 text-sm font-bold bg-gold text-brand-950 rounded-lg hover:brightness-105 transition flex items-center gap-2">
              <Mail size={16} />
              <span>{t.navContact}</span>
            </a>
            <button onClick={() => setShowCvModal(true)} className="px-6 py-3 text-sm font-bold text-white rounded-lg border border-white/60 hover:bg-white/10 transition-colors flex items-center gap-2">
              <FileDown size={16} />
              <span>{t.downloadCV}</span>
            </button>
          </div>
        </div>

        {/* Portrait with a trial-balance "receipt" pinned over it */}
        <div className="lg:col-span-5 relative pb-44 lg:pb-40">
          <div className="relative aspect-[4/5] max-w-[17rem] ms-auto me-4 sm:me-10 rounded-2xl overflow-hidden border-4 border-white/10 shadow-2xl bg-brand-800">
            <img
              src={portfolio.portraitImage}
              alt={`${portfolio.name} portrait`}
              className="absolute inset-0 w-full h-full object-cover object-top"
              referrerPolicy="no-referrer"
            />
            <div className="absolute top-3 end-3 flex items-center gap-1.5 bg-brand-950/80 backdrop-blur-sm rounded-full px-2.5 py-1">
              <span className="h-2 w-2 rounded-full bg-gold"></span>
              <span className="text-[11px] font-bold text-white">{OPEN_TO_WORK[lang]}</span>
            </div>
          </div>

          <div className="absolute bottom-0 start-0 w-[19rem] max-w-[92%] bg-paper text-slate-900 rounded-md shadow-[8px_8px_0_rgba(0,0,0,0.25)] p-5">
            <span className="absolute -top-3 end-6 rotate-3 bg-gold/90 text-brand-950 text-[11px] font-bold px-3 py-1 shadow-sm">
              {LEDGER_NOTE[lang]}
            </span>
            <div className="flex items-baseline justify-between border-b border-dashed border-slate-300 pb-2 mb-1">
              <p className="text-sm font-bold">{LEDGER_TITLE[lang]}</p>
              <p className="text-[11px] text-slate-500" dir="ltr">{portfolio.name}</p>
            </div>
            <ul className="text-[13px]">
              {rows.map((row) => (
                <li key={row.code} className="flex items-center justify-between gap-3 py-2 border-b border-slate-200">
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-slate-500" dir="ltr">{row.code}</span>
                    <span className="truncate text-slate-600">{row.label}</span>
                  </span>
                  <span className="font-bold text-brand-800 whitespace-nowrap">{row.value}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between pt-3 mt-1 border-t-4 border-double border-slate-800">
              <span className="font-mono text-lg font-bold text-slate-800" dir="ltr">Σ =</span>
              <span className="text-base font-bold">{LEDGER_TOTAL[lang]}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
