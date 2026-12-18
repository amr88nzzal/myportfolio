import React, { useState } from 'react';
import { ShieldAlert, Trash } from 'lucide-react';
import { translations } from '../../i18n';
import type { ContactMessage } from '../../types';
import { type Lang } from '../../lib/helpers';

interface AdminInboxTabProps {
  deleteMessage: (...args: any[]) => any;
  lang: Lang;
  loadMessages: (...args: any[]) => any;
  markMessageRead: (...args: any[]) => any;
  messages: ContactMessage[];
  restoreMessage: (...args: any[]) => any;
  tr3: (en: string, ar: string, de: string) => string;
}

export default function AdminInboxTab({ deleteMessage, lang, loadMessages, markMessageRead, messages, restoreMessage, tr3 }: AdminInboxTabProps) {
  const [filter, setFilter] = useState<'inbox' | 'spam'>('inbox');
  const inboxMessages = messages.filter((m) => m.status !== 'spam');
  const spamMessages = messages.filter((m) => m.status === 'spam');
  const visibleMessages = filter === 'spam' ? spamMessages : inboxMessages;

  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5" role="tablist" aria-label={tr3('Message filter', 'فلتر الرسائل', 'Nachrichtenfilter')}>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'inbox'}
              onClick={() => setFilter('inbox')}
              className={`text-xs font-bold px-4 min-h-[40px] border rounded-lg ${filter === 'inbox' ? 'bg-amber-600 text-white border-amber-600' : 'hover:border-amber-600/50'}`}
            >
              {tr3('Inbox', 'الوارد', 'Posteingang')} ({inboxMessages.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'spam'}
              onClick={() => setFilter('spam')}
              className={`text-xs font-bold px-4 min-h-[40px] border rounded-lg ${filter === 'spam' ? 'bg-red-600 text-white border-red-600' : 'hover:border-red-500/50'}`}
            >
              {tr3('Quarantined spam', 'سبام محجور', 'Spam-Quarantäne')} ({spamMessages.length})
            </button>
          </div>
          <button type="button" onClick={loadMessages} className="text-xs font-bold px-4 min-h-[40px] border rounded-lg hover:border-amber-600/50">
            {tr3('Refresh', 'تحديث', 'Aktualisieren')}
          </button>
        </div>

        {visibleMessages.length === 0 ? (
          <p className="text-center py-6 text-xs text-gray-500">
            {filter === 'spam'
              ? tr3('No quarantined spam messages.', 'لا توجد رسائل سبام محجورة.', 'Keine Nachrichten in der Spam-Quarantäne.')
              : translations[lang].adminNoMessages}
          </p>
        ) : (
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {visibleMessages.map((m) => (
              <div key={m.id} className={`p-4 rounded-xl border transition-colors ${m.status === 'spam' ? 'bg-red-500/5 border-red-500/30' : m.isRead ? 'bg-white dark:bg-[#111A2E] border-slate-200 dark:border-slate-800' : 'bg-amber-500/5 border-amber-600/30'}`}>
                <div className="flex justify-between items-start gap-2 mb-2">
                  <div>
                    <span className="text-xs font-bold">{m.name}</span>
                    {m.status === 'spam' && (
                      <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-red-600/10 text-red-600 dark:text-red-400 border border-red-500/30 px-2 py-0.5 text-[10px] font-bold">
                        <ShieldAlert size={11} />
                        {tr3('Spam', 'سبام', 'Spam')}{typeof m.spamScore === 'number' ? ` · ${m.spamScore}` : ''}
                      </span>
                    )}
                    <span className="text-gray-400 text-[10px] block font-mono">{m.email} · {m.date}</span>
                    {m.status === 'spam' && m.spamReasons && m.spamReasons.length > 0 && (
                      <span className="text-gray-400 text-[10px] block font-mono" dir="ltr">{m.spamReasons.join(', ')}</span>
                    )}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {m.status === 'spam' ? (
                      <button onClick={() => restoreMessage(m.id)} className="px-2.5 min-h-[32px] bg-emerald-600 text-white text-[11px] font-bold rounded">
                        {tr3('Not spam', 'ليست سبام', 'Kein Spam')}
                      </button>
                    ) : !m.isRead && (
                      <button onClick={() => markMessageRead(m.id)} className="px-2.5 min-h-[32px] bg-amber-600 text-white text-[11px] font-bold rounded">
                        {translations[lang].adminMarkRead}
                      </button>
                    )}
                    <button onClick={() => deleteMessage(m.id)} aria-label="Delete" className="p-2 text-red-400 hover:text-red-600"><Trash size={14} /></button>
                  </div>
                </div>
                <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-200 mb-1">{m.subject}</h4>
                <p className="text-xs text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-slate-900 p-2.5 rounded border border-slate-100 dark:border-slate-800 leading-relaxed text-start whitespace-pre-wrap">{m.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
