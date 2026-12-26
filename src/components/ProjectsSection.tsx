import React from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import { translations } from '../i18n';
import ProjectFrame from './ProjectFrame';
import type { PortfolioData } from '../types';
import { type Lang } from '../lib/helpers';

interface ProjectsSectionProps {
  lang: Lang;
  portfolio: PortfolioData;
}

export default function ProjectsSection({ lang, portfolio }: ProjectsSectionProps) {
  // The first project is a full-width card; pick the column count that fills the rows below it
  const threeColumns = (portfolio.projects.length - 1) % 3 === 0;
  return (
    <>
      <section id="projects" className="space-y-6">
        <div className="max-w-6xl mx-auto space-y-1 pb-4 border-b border-slate-200 dark:border-slate-800">
          <p className="font-mono text-xs font-bold text-gold-deep dark:text-gold" aria-hidden="true"><span dir="ltr">01 {'</>'}</span></p>
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-brand-900 dark:text-white">{translations[lang].projectsHeader}</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">{translations[lang].projectsSub}</p>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-2 gap-6 max-w-6xl mx-auto ${threeColumns ? 'lg:grid-cols-3' : ''}`}>
          {portfolio.projects.map((project, index) => {
            // The first project leads the section as a full-width card
            const featured = index === 0;
            return (
            <article key={project.id} className={`group bg-white dark:bg-[#111A2E] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800/80 flex flex-col hover:shadow-lg hover:border-gold-deep/50 dark:hover:border-gold/40 transition-[box-shadow,border-color] duration-300 ${featured ? 'md:col-span-full lg:flex-row' : ''}`}>
              <ProjectFrame image={project.image} mobileImage={project.mobileImage} alt={project.title[lang]} link={project.link} className={featured ? 'lg:w-[62%] lg:shrink-0' : ''} />

              <div className={`p-5 space-y-3 flex-1 min-w-0 flex flex-col justify-between ${featured ? 'lg:p-7' : ''}`}>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold">
                    <span className="bg-amber-600 text-white px-2 py-0.5 rounded">{{ en: 'Demo', ar: 'تجريبي', de: 'Demo' }[lang]}</span>
                    <span className="text-amber-700 dark:text-gold">{project.category[lang]}</span>
                  </div>
                  <div className="space-y-1">
                    <h3 className={`${featured ? 'text-base sm:text-lg' : 'text-sm'} font-bold text-slate-900 dark:text-white leading-snug`}>{project.title[lang]}</h3>
                    <p className="text-xs text-slate-600 dark:text-zinc-300 text-start leading-relaxed">{project.description[lang]}</p>
                  </div>

                  {Boolean(
                    project.demoCredentials && (
                      (project.demoCredentials.organization && project.demoCredentials.organization.trim()) ||
                      (project.demoCredentials.username && project.demoCredentials.username.trim()) ||
                      (project.demoCredentials.password && project.demoCredentials.password.trim()) ||
                      (project.demoCredentials.method && project.demoCredentials.method.trim())
                    )
                  ) && (
                    <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-lg p-2.5 text-[11px] font-mono space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 flex items-center gap-1">
                        <KeyRound size={11} />
                        <span>{{ en: 'Demo credentials & access', ar: 'بيانات وطريقة الدخول التجريبي', de: 'Demo-Zugangsdaten & Zugriff' }[lang]}</span>
                      </div>
                      <div className="flex flex-col gap-1 text-slate-700 dark:text-zinc-300">
                        {project.demoCredentials?.method?.trim() && (
                          <div className="text-[11px] font-sans text-slate-600 dark:text-zinc-300 leading-snug pb-0.5">
                            <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400 block uppercase">
                              {{ en: 'Access Method:', ar: 'طريقة الدخول:', de: 'Zugriffsmethode:' }[lang]}
                            </span>
                            <span>{project.demoCredentials.method}</span>
                          </div>
                        )}
                        {project.demoCredentials?.organization?.trim() && (
                          <span className="truncate">
                            <b className="font-semibold text-slate-500 dark:text-slate-400">
                              {{ en: 'Store ID:', ar: 'معرّف المتجر:', de: 'Shop-ID:' }[lang]}{' '}
                            </b>
                            <code dir="ltr" className="inline-block bg-slate-200/50 dark:bg-slate-800 px-1 py-0.5 rounded select-all text-slate-900 dark:text-zinc-100">
                              {project.demoCredentials.organization}
                            </code>
                          </span>
                        )}
                        {project.demoCredentials?.username?.trim() && (
                          <span className="truncate">
                            <b className="font-semibold text-slate-500 dark:text-slate-400">
                              {{ en: 'User:', ar: 'المستخدم:', de: 'Benutzer:' }[lang]}{' '}
                            </b>
                            <code dir="ltr" className="inline-block bg-slate-200/50 dark:bg-slate-800 px-1 py-0.5 rounded select-all text-slate-900 dark:text-zinc-100">
                              {project.demoCredentials.username}
                            </code>
                          </span>
                        )}
                        {project.demoCredentials?.password?.trim() && (
                          <span className="truncate">
                            <b className="font-semibold text-slate-500 dark:text-slate-400">
                              {{ en: 'Pass:', ar: 'كلمة المرور:', de: 'Passwort:' }[lang]}{' '}
                            </b>
                            <code dir="ltr" className="inline-block bg-slate-200/50 dark:bg-slate-800 px-1 py-0.5 rounded select-all text-slate-900 dark:text-zinc-100">
                              {project.demoCredentials.password}
                            </code>
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-400 uppercase">
                    {project.tech.map((tc, idx) => (
                      <span key={idx}>{tc} {idx < project.tech.length - 1 ? '·' : ''}</span>
                    ))}
                  </div>
                  <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3 flex flex-col gap-2 text-xs">
                    <span className="font-semibold text-slate-600 dark:text-zinc-300">{project.metrics[lang]}</span>
                    <a href={project.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg border border-amber-600/30 bg-amber-500/10 hover:bg-amber-500/20 text-xs uppercase font-bold text-amber-700 dark:text-amber-500 transition-colors">
                      <span>{translations[lang].viewProjectBtn}</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
              </div>
            </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
