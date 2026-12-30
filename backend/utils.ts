// Pure helpers used by server.ts. They have no Express/Node-server dependencies,
// so they can be unit-tested (see tests/utils.test.ts).
import crypto from 'crypto';
import type { ContributionCalendar, ContributionDay } from '../src/types';

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

/** Compare two secrets in constant time (different lengths are simply "not equal"). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Escape text before placing it inside HTML (Telegram HTML messages, e-mail templates). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Accepts a bare bot token or a full Telegram API URL and returns just the token. */
export function sanitizeTelegramToken(rawToken: string): string {
  if (!rawToken) return '';
  const raw = rawToken.trim();
  // Real tokens look like 123456789:AAH... (digits, colon, 20+ URL-safe characters)
  const match = raw.match(/\d{6,}:[A-Za-z0-9_-]{20,}/);
  if (match) return match[0];
  return raw.replace(/\/getUpdates.*/, '').replace(/\/sendMessage.*/, '').replace(/\/$/, '').trim();
}

/** True for crawlers, monitors and command-line clients (they should not trigger visit alerts). */
export function isBotUserAgent(userAgent: string | undefined): boolean {
  const ua = String(userAgent || '');
  return !ua || /bot|crawl|spider|slurp|preview|monitor|uptime|curl|wget|python-requests|headless|lighthouse|facebookexternalhit/i.test(ua);
}

/** True only when a visit ping carries the visitor's explicit agreement to the visit notice. */
export function hasVisitConsent(body: unknown): boolean {
  return (body as { consent?: { visit?: unknown } } | null | undefined)?.consent?.visit === true;
}

/** Rough browser / OS / device summary from a User-Agent string (no external library). */
export function describeUserAgent(userAgent: string | undefined): { browser: string; os: string; device: string } {
  const ua = String(userAgent || '');
  const pick = (rules: Array<[RegExp, string]>, fallback: string) => {
    for (const [re, name] of rules) {
      const m = ua.match(re);
      if (m) return m[1] ? `${name} ${m[1]}` : name;
    }
    return fallback;
  };
  const browser = pick([
    [/Edg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/FxiOS\/(\d+)/, 'Firefox'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari/, 'Safari'],
  ], 'Unknown browser');
  const os = pick([
    [/Windows NT 10/, 'Windows 10/11'],
    [/Windows NT/, 'Windows'],
    [/(?:iPhone|iPad|iPod).*? OS (\d+)/, 'iOS'],
    [/Android (\d+)/, 'Android'],
    [/Mac OS X/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ], 'Unknown OS');
  const device = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|Android/i.test(ua) ? 'Mobile' : 'Desktop';
  return { browser, os, device };
}

/** Country code (e.g. "DE") to a flag emoji; empty for unknown codes such as "XX" or "T1" (Tor). */
export function countryFlag(code: string | undefined): string {
  const cc = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc) || cc === 'XX' || cc === 'T1') return '';
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Keeps a short, single-line value from untrusted input (headers or request body). */
export function cleanText(value: unknown, max = 120): string {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

/** Shortens long text and marks the cut, without splitting an emoji (surrogate pair) in half. */
export function truncateText(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

// ---------------------------------------------------------------------------
// Admin session tokens: "<expiry-ms>.<HMAC-SHA256(expiry)>"
// ---------------------------------------------------------------------------
export function createSessionTokens(secret: string, ttlMs: number) {
  const signature = (expiry: string) => crypto.createHmac('sha256', secret).update(expiry).digest('base64url');
  return {
    sign(now: number = Date.now()): string {
      const expiry = String(now + ttlMs);
      return `${expiry}.${signature(expiry)}`;
    },
    verify(token: string | undefined, now: number = Date.now()): boolean {
      if (!token) return false;
      const [expiry, sig] = token.split('.');
      if (!expiry || !sig || !(Number(expiry) >= now)) return false;
      return safeEqual(sig, signature(expiry));
    }
  };
}

// ---------------------------------------------------------------------------
// Sliding-window rate limiter (in memory)
// ---------------------------------------------------------------------------
export function createRateLimiter() {
  const hits = new Map<string, number[]>();
  return {
    /** Records a hit and tells whether it is allowed (at most `max` hits per `windowMs`). */
    check(key: string, max: number, windowMs: number, now: number = Date.now()): { ok: boolean; retryAfterSec: number } {
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        const retryAfterMs = windowMs - (now - recent[0]);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }
      recent.push(now);
      hits.set(key, recent);
      return { ok: true, retryAfterSec: 0 };
    },
    /** Drops keys that have no hits within `maxAgeMs` (keeps memory bounded). */
    cleanup(now: number = Date.now(), maxAgeMs: number = 3600 * 1000): void {
      for (const [key, times] of hits) {
        if (!times.some((t) => now - t < maxAgeMs)) hits.delete(key);
      }
    },
    size(): number {
      return hits.size;
    }
  };
}

// ---------------------------------------------------------------------------
// Uploaded images
// ---------------------------------------------------------------------------
export type ImageType = 'jpg' | 'png' | 'gif' | 'webp';

/** Detects the real image type from the first bytes (never trust the file name or MIME type). */
export function detectImageType(buffer: Buffer): ImageType | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

/** Only files created by the admin upload endpoint match this name pattern. */
export const UPLOAD_NAME = /^user_upload_[\w-]+\.(png|jpe?g|webp|gif)$/i;

/** All file names under /src/assets/images/ that appear anywhere in the given data. */
export function referencedImageFiles(data: unknown): Set<string> {
  const found = new Set<string>();
  const text = JSON.stringify(data ?? {});
  const re = /\/src\/assets\/images\/([\w.-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) found.add(m[1]);
  return found;
}

/** Uploaded files that were used by `previous` but are no longer used by `next` (safe to delete). */
export function orphanedUploads(previous: unknown, next: unknown): string[] {
  const stillUsed = referencedImageFiles(next);
  return [...referencedImageFiles(previous)].filter((file) => !stillUsed.has(file) && UPLOAD_NAME.test(file));
}

// ---------------------------------------------------------------------------
// GitHub contribution calendar
// ---------------------------------------------------------------------------

/**
 * Reads the HTML fragment of github.com/users/<name>/contributions.
 * Each day is a cell with data-date and data-level (0-4); its count is only in the tooltip
 * linked by `for`, e.g. "12 contributions on May 3rd." or "No contributions on ...".
 * Returns null when the page does not look like a calendar with readable counts.
 */
export function parseContributionCalendar(html: string): ContributionCalendar | null {
  const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

  const counts = new Map<string, number>();
  for (const [, tag, text] of html.matchAll(/<tool-tip(\s[^>]*)>([^<]*)/g)) {
    const id = attribute(tag, 'for');
    const count = text.trim().match(/^(No|[\d,]+) contributions?\b/)?.[1];
    if (id && count) counts.set(id, count === 'No' ? 0 : Number(count.replace(/,/g, '')));
  }

  const days: ContributionDay[] = [];
  for (const [tag] of html.matchAll(/<(?:td|rect)\s[^>]*>/g)) {
    const date = attribute(tag, 'data-date');
    const level = Number(attribute(tag, 'data-level'));
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(level >= 0 && level <= 4)) continue;
    const count = counts.get(attribute(tag, 'id') ?? '');
    if (count === undefined) return null;
    days.push({ date, count, level });
  }
  if (days.length === 0) return null;

  // The table is written weekday by weekday; the page needs calendar order
  days.sort((a, b) => a.date.localeCompare(b.date));
  return { total: days.reduce((sum, day) => sum + day.count, 0), days };
}
