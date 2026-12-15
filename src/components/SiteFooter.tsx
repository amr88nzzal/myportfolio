import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { PortfolioData } from '../types';
import { isProfileUrl, type Lang } from '../lib/helpers';
import { openPrivacySettings } from '../lib/consent';

interface SiteFooterProps {
  portfolio: PortfolioData;
  lang: Lang;
}

export default function SiteFooter({ portfolio, lang }: SiteFooterProps) {
  return (
    <>
      <footer className="bg-brand-950 text-white/80 border-t border-white/10 py-8 print:hidden transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="text-center sm:text-start">
            <span className="text-xs font-bold font-mono text-gold uppercase tracking-wider">{portfolio.name}</span>
            <p className="text-[11px] text-white/55 mt-0.5">&copy; {new Date().getFullYear()} {portfolio.name} &middot; {portfolio.contact.email}</p>
          </div>
          <div className="flex gap-4 text-[11px] font-bold uppercase tracking-wider">
            {portfolio.socials.github && (
            <a href={portfolio.socials.github} target="_blank" rel="noopener noreferrer" className="hover:text-gold transition-colors flex items-center gap-1">
              <span>GitHub</span> <ExternalLink size={8} />
            </a>
            )}
            {isProfileUrl(portfolio.socials.linkedin) && (
              <a href={portfolio.socials.linkedin} target="_blank" rel="noopener noreferrer" className="hover:text-gold transition-colors flex items-center gap-1">
              <span>LinkedIn</span> <ExternalLink size={8} />
            </a>
            )}
            <a href={`mailto:${portfolio.contact.email}`} className="hover:text-gold transition-colors flex items-center gap-1">
              <span>Email</span> <ExternalLink size={8} />
            </a>
            <button type="button" onClick={openPrivacySettings} className="hover:text-gold transition-colors uppercase tracking-wider font-bold">
              {{ en: 'Privacy settings', ar: 'إعدادات الخصوصية', de: 'Datenschutz-Einstellungen' }[lang]}
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
