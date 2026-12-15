import React from 'react';
import { tickerText, type Lang } from '../lib/helpers';

interface MarqueeRibbonProps {
  lang: Lang;
}

const SYMBOLS = ['∑', '</>', '%', '{ }', '±', '=>', '÷', '01'];

export default function MarqueeRibbon({ lang }: MarqueeRibbonProps) {
  const items = tickerText[lang].split('·').map((s) => s.trim()).filter(Boolean);
  return (
    <>
      <div dir="ltr" aria-hidden="true" className="w-full overflow-hidden bg-brand-950 text-white/85 py-3 border-y border-white/10 relative print:hidden">
        <div className={`animate-marquee whitespace-nowrap flex items-center gap-5 text-xs font-bold ${lang === 'ar' ? '' : 'uppercase tracking-widest font-mono'}`}>
          {[0, 1].map((copy) => items.map((item, i) => (
            <React.Fragment key={`${copy}-${i}`}>
              <span dir="auto">{item}</span>
              <span className="font-mono text-gold text-sm">{SYMBOLS[i % SYMBOLS.length]}</span>
            </React.Fragment>
          )))}
        </div>
      </div>
    </>
  );
}
