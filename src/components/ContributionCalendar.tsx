import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContributionCalendar as CalendarData, ContributionDay } from '../types';
import { type Lang } from '../lib/helpers';

interface ContributionCalendarProps {
  calendar: CalendarData;
  lang: Lang;
}

const LOCALES: Record<Lang, string> = { ar: 'ar-u-nu-latn', de: 'de-DE', en: 'en-GB' };

const TEXT = {
  en: { less: 'Less', more: 'More', month: 'Month', count: 'Contributions' },
  ar: { less: 'أقل', more: 'أكثر', month: 'الشهر', count: 'المساهمات' },
  de: { less: 'Weniger', more: 'Mehr', month: 'Monat', count: 'Beiträge' }
};

const LEVELS = [0, 1, 2, 3, 4];

// Dates are plain calendar days: read and print them in UTC so no time zone shifts them
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);

export default function ContributionCalendar({ calendar, lang }: ContributionCalendarProps) {
  const text = TEXT[lang];
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ day: ContributionDay; x: number; y: number } | null>(null);

  const { cells, months, weekdays, weekCount, monthTotals, dayFormat } = useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(LOCALES[lang], { ...options, timeZone: 'UTC' });
    const monthShort = format({ month: 'short' });
    const monthLong = format({ month: 'long', year: 'numeric' });
    const weekdayShort = format({ weekday: 'short' });

    const start = toDate(calendar.days[0].date);
    const offset = start.getUTCDay(); // weeks start on Sunday, as on GitHub
    const cells = calendar.days.map((day) => {
      const index = Math.round((toDate(day.date).getTime() - start.getTime()) / 86_400_000) + offset;
      return { day, week: Math.floor(index / 7), weekday: index % 7 };
    });
    const weekCount = cells[cells.length - 1].week + 1;

    const months: { label: string; week: number }[] = [];
    const monthTotals = new Map<string, number>();
    let lastMonth = '';
    for (const { day, week } of cells) {
      const key = day.date.slice(0, 7);
      if (key !== lastMonth) {
        months.push({ label: monthShort.format(toDate(day.date)), week });
        lastMonth = key;
      }
      const label = monthLong.format(toDate(day.date));
      monthTotals.set(label, (monthTotals.get(label) ?? 0) + day.count);
    }

    return {
      cells,
      weekCount,
      monthTotals: [...monthTotals],
      // A label needs about three columns before the next one starts or the grid ends
      months: months.filter((month, i) => (months[i + 1]?.week ?? weekCount) - month.week >= 3),
      // 4 January 1970 was a Sunday
      weekdays: [1, 3, 5].map((row) => ({ row, label: weekdayShort.format(new Date(Date.UTC(1970, 0, 4 + row))) })),
      dayFormat: format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    };
  }, [calendar, lang]);

  // On narrow screens the year scrolls sideways: start at the most recent weeks
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const end = el.scrollWidth - el.clientWidth;
    el.scrollLeft = getComputedStyle(el).direction === 'rtl' ? -end : end;
  }, [calendar, lang]);

  const show = (day: ContributionDay) => (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // Keep the centred tooltip inside the window
    const x = Math.min(Math.max(box.left + box.width / 2, 120), window.innerWidth - 120);
    setActive({ day, x, y: box.top });
  };

  // The tooltip has a fixed position, so any scrolling would leave it behind.
  // On touch screens it stays after the tap, until the next tap or scroll.
  useEffect(() => {
    if (!active) return;
    const hide = () => setActive(null);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('pointerdown', hide, { capture: true });
    return () => {
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('pointerdown', hide, { capture: true });
    };
  }, [active]);

  return (
    <div className="contributions space-y-3">
      <div ref={scroller} className="overflow-x-auto pb-2" aria-hidden="true" onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}>
        <div
          className="grid gap-[3px] min-w-[760px] text-[11px] leading-none text-slate-500 dark:text-zinc-400"
          style={{ gridTemplateColumns: `max-content repeat(${weekCount}, minmax(0, 1fr))` }}
        >
          {months.map((month) => (
            <span key={month.week} className="whitespace-nowrap pb-1.5" style={{ gridRow: 1, gridColumn: `${month.week + 2} / span 3` }}>
              {month.label}
            </span>
          ))}
          {weekdays.map(({ row, label }) => (
            <span key={row} className="self-center pe-1.5" style={{ gridRow: row + 2, gridColumn: 1 }}>{label}</span>
          ))}
          {cells.map(({ day, week, weekday }) => (
            <span
              key={day.date}
              data-date={day.date}
              onPointerEnter={show(day)}
              onPointerDown={show(day)}
              className="aspect-square rounded-[3px] hover:outline-2 hover:outline-slate-500 dark:hover:outline-white"
              style={{ gridRow: weekday + 2, gridColumn: week + 2, backgroundColor: `var(--level-${day.level})` }}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400" aria-hidden="true">
        <span>{text.less}</span>
        {LEVELS.map((level) => (
          <span key={level} className="size-3 rounded-[3px]" style={{ backgroundColor: `var(--level-${level})` }} />
        ))}
        <span>{text.more}</span>
      </div>

      {/* Screen readers get monthly totals instead of 365 squares */}
      <div className="sr-only">
        <table>
          <thead><tr><th scope="col">{text.month}</th><th scope="col">{text.count}</th></tr></thead>
          <tbody>
            {monthTotals.map(([label, count]) => <tr key={label}><th scope="row">{label}</th><td>{count}</td></tr>)}
          </tbody>
        </table>
      </div>

      {active && (
        <div
          className="fixed z-50 w-max max-w-[230px] -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 dark:bg-white px-2.5 py-1.5 text-center text-xs text-white dark:text-slate-900 shadow-lg pointer-events-none"
          style={{ left: active.x, top: active.y - 6 }}
          aria-hidden="true"
        >
          <span className="block font-bold">{text.count}: {active.day.count}</span>
          <span className="block opacity-80">{dayFormat.format(toDate(active.day.date))}</span>
        </div>
      )}
    </div>
  );
}
