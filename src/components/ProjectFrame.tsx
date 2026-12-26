import React from 'react';
import { Lock } from 'lucide-react';
import LedgerPattern from './LedgerPattern';

interface ProjectFrameProps {
  image: string;
  mobileImage?: string;
  alt: string;
  link: string;
  className?: string;
}

const hostOf = (link: string) => {
  try {
    return new URL(link).host;
  } catch {
    return link;
  }
};

/**
 * Project picture: a plain screenshot shown inside a browser window (and, when there is
 * a phone screenshot, a phone in front of it) on the ledger-ink backdrop. The frame is
 * drawn in CSS, so pictures uploaded from the admin panel get the same look.
 */
export default function ProjectFrame({ image, mobileImage, alt, link, className = '' }: ProjectFrameProps) {
  return (
    <div dir="ltr" className={`project-frame relative isolate overflow-hidden flex items-center justify-center px-[7%] py-[8%] ${className}`}>
      <LedgerPattern className="-z-10" />
      <div className="relative w-full transition-transform duration-500 ease-out motion-safe:group-hover:-translate-y-1">
        <div className="overflow-hidden rounded-lg bg-white ring-1 ring-white/20 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)]">
          <div className="flex items-center gap-2 h-6 px-2.5 bg-[#F3F1EA] border-b border-black/10">
            <span className="flex gap-1" aria-hidden="true">
              <i className="h-1.5 w-1.5 rounded-full bg-brand-900/25" />
              <i className="h-1.5 w-1.5 rounded-full bg-brand-900/25" />
              <i className="h-1.5 w-1.5 rounded-full bg-gold-deep" />
            </span>
            <span className="mx-auto flex min-w-0 items-center gap-1 rounded bg-white px-2 font-mono text-[10px] leading-4 text-slate-600">
              <Lock size={8} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{hostOf(link)}</span>
            </span>
            <span className="w-6" aria-hidden="true" />
          </div>
          <img src={image} alt={alt} loading="lazy" width={1280} height={800} className="block w-full aspect-[16/10] object-cover object-top" referrerPolicy="no-referrer" />
        </div>
        {mobileImage && (
          <div className="absolute -bottom-[7%] -left-[3.5%] w-[19%] rounded-[12%/5.6%] bg-[#0B1120] p-[0.9%] ring-1 ring-gold/60 shadow-[0_16px_32px_-6px_rgba(0,0,0,0.7)] transition-transform duration-500 ease-out motion-safe:group-hover:-translate-y-1">
            <img src={mobileImage} alt="" loading="lazy" width={300} height={649} className="block w-full aspect-[300/649] rounded-[10%/4.6%] object-cover object-top" referrerPolicy="no-referrer" />
          </div>
        )}
      </div>
    </div>
  );
}
