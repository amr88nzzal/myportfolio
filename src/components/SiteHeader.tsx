import React from 'react';
import { Lock, Moon, Sun } from 'lucide-react';
import { translations } from '../i18n';
import { type Lang } from '../lib/helpers';

interface SiteHeaderProps {
  activeSection: any;
  darkMode: boolean;
  handleToggleDarkMode: (...args: any[]) => any;
  isAdminUnlocked: boolean;
  lang: Lang;
  setActiveSection: (value: any) => void;
  setLang: (value: any) => void;
  setShowAdminPanel: (value: any) => void;
  showAdminEntry: boolean;
  showAdminPanel: boolean;
}

export default function SiteHeader({ activeSection, darkMode, handleToggleDarkMode, isAdminUnlocked, lang, setActiveSection, setLang, setShowAdminPanel, showAdminEntry, showAdminPanel }: SiteHeaderProps) {
  return (
    <>
      <header className="sticky top-0 z-40 bg-brand-900/95 dark:bg-brand-950/95 text-white backdrop-blur-md border-b border-white/10 transition-colors duration-300 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <a href="#" className="text-lg font-bold tracking-tight hover:text-gold transition-colors uppercase font-mono flex items-center gap-2">
              <span className="text-gold" aria-hidden="true">∑&lt;/&gt;</span> AMRO NAZZAL
            </a>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold uppercase tracking-wider">
            <a href="#about" onClick={() => setActiveSection('hero')} className={`hover:text-gold transition-colors ${activeSection === 'hero' ? 'text-gold font-bold' : 'text-white/75'}`}>
              {translations[lang].navHome}
            </a>
            <a href="#projects" onClick={() => setActiveSection('projects')} className={`hover:text-gold transition-colors ${activeSection === 'projects' ? 'text-gold font-bold' : 'text-white/75'}`}>
              {translations[lang].navProjects}
            </a>
            <a href="#experience" onClick={() => setActiveSection('experience')} className={`hover:text-gold transition-colors ${activeSection === 'experience' ? 'text-gold font-bold' : 'text-white/75'}`}>
              {translations[lang].navExperience}
            </a>
            <a href="#skills" onClick={() => setActiveSection('skills')} className={`hover:text-gold transition-colors ${activeSection === 'skills' ? 'text-gold font-bold' : 'text-white/75'}`}>
              {translations[lang].navSkills}
            </a>
            <a href="#github" onClick={() => setActiveSection('github')} className={`hover:text-gold transition-colors ${activeSection === 'github' ? 'text-gold font-bold' : 'text-white/75'}`}>
              GitHub
            </a>
            <a href="#contact" onClick={() => setActiveSection('contact')} className={`hover:text-gold transition-colors ${activeSection === 'contact' ? 'text-gold font-bold' : 'text-white/75'}`}>
              {translations[lang].navContact}
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-white/10 rounded-lg p-0.5 border border-white/15" dir="ltr">
              <button onClick={() => setLang('en')} aria-label="English" className={`px-3 py-2 text-xs font-bold rounded ${lang === 'en' ? 'bg-white text-brand-900 shadow-sm' : 'text-white/70'}`}>EN</button>
              <button onClick={() => setLang('ar')} aria-label="العربية" className={`px-3 py-2 text-xs font-bold rounded ${lang === 'ar' ? 'bg-white text-brand-900 shadow-sm font-arabic' : 'text-white/70'}`}>عربي</button>
              <button onClick={() => setLang('de')} aria-label="Deutsch" className={`px-3 py-2 text-xs font-bold rounded ${lang === 'de' ? 'bg-white text-brand-900 shadow-sm' : 'text-white/70'}`}>DE</button>
            </div>

            <button onClick={handleToggleDarkMode} aria-label="Toggle theme" className="p-2.5 rounded-lg border border-white/20 hover:bg-white/10 text-white transition-colors">
              {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            {(showAdminEntry || isAdminUnlocked || showAdminPanel) && (
            <button aria-label="Admin" onClick={() => setShowAdminPanel(!showAdminPanel)} className={`p-1.5 rounded-lg border transition-all ${showAdminPanel ? 'bg-amber-600 text-white border-amber-600' : 'border-white/20 text-white hover:bg-white/10'}`}>
              <Lock size={13} />
            </button>
            )}
          </div>
        </div>
        <nav aria-label="Sections" className="lg:hidden border-t border-white/10 overflow-x-auto">
          <div className="flex gap-1 px-4 sm:px-6 py-1.5 w-max min-w-full">
            {[['projects', translations[lang].navProjects], ['experience', translations[lang].navExperience], ['skills', translations[lang].navSkills], ['github', 'GitHub'], ['contact', translations[lang].navContact]].map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={() => setActiveSection(id)} className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wide rounded-lg whitespace-nowrap transition-colors ${activeSection === id ? 'text-gold bg-white/10' : 'text-white/75'}`}>{label}</a>
            ))}
          </div>
        </nav>
      </header>
    </>
  );
}
