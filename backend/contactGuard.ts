// Pure anti-spam helpers for the public contact form.
// No Express, filesystem, network, or third-party service dependencies: server.ts
// owns persistence and HTTP, while everything security-sensitive and testable
// (signed tokens, scoring, limits, retention) lives here.
import crypto from 'crypto';
import { safeEqual } from './utils';

export const CONTACT_FORM_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const CONTACT_FORM_MIN_AGE_MS = 4_000;
export const CONTACT_CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const CONTACT_CHALLENGE_MAX_ATTEMPTS = 3;
export const CONTACT_IP_LIMIT = 3;
export const CONTACT_IP_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const CONTACT_EMAIL_LIMIT = 2;
export const CONTACT_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000; // 1 day
export const CONTACT_DUPLICATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const CONTACT_NOTIFICATION_LIMIT = 5;
export const CONTACT_NOTIFICATION_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const CONTACT_CHALLENGE_SCORE = 35;
export const CONTACT_SPAM_SCORE = 70;
export const CONTACT_INBOX_RETENTION = 500;
export const CONTACT_SPAM_RETENTION = 200;

const MAX_GUARD_ATTEMPTS = 5_000;
const MAX_USED_FORM_NONCES = 5_000;
const MAX_CHALLENGES = 1_000;

export type ContactOutcome = 'inbox' | 'spam' | 'duplicate';

export interface ContactGuardAttempt {
  ipHash: string;
  emailHash: string;
  contentHash: string;
  messageHash: string;
  at: number;
  outcome: ContactOutcome;
}

export interface ContactGuardState {
  version: 1;
  attempts: ContactGuardAttempt[];
  usedFormNonces: Array<{ hash: string; exp: number }>;
  challenges: Array<{ hash: string; exp: number; attempts: number; consumedAt?: number }>;
  notifications: number[];
}

export function emptyContactGuardState(): ContactGuardState {
  return { version: 1, attempts: [], usedFormNonces: [], challenges: [], notifications: [] };
}

function hmac(secret: string, purpose: string, value: string): string {
  return crypto.createHmac('sha256', secret).update(`${purpose}\0${value}`).digest('base64url');
}

/** Salted-by-secret identifier hash; the raw IP/e-mail is never persisted in the guard file. */
export function hashGuardValue(secret: string, kind: 'ip' | 'email' | 'content' | 'message' | 'nonce' | 'challenge', value: string): string {
  return hmac(secret, `contact-guard:${kind}`, value);
}

function encodePayload(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodePayload(encoded: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function signPayload(secret: string, purpose: string, payload: Record<string, unknown>): string {
  const encoded = encodePayload(payload);
  return `${encoded}.${hmac(secret, purpose, encoded)}`;
}

function verifySignedPayload(
  secret: string,
  purpose: string,
  token: unknown
): Record<string, unknown> | null {
  if (typeof token !== 'string' || token.length > 2_048) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!safeEqual(signature, hmac(secret, purpose, encoded))) return null;
  return decodePayload(encoded);
}

export interface IssuedContactFormToken {
  token: string;
  issuedAt: number;
  expiresAt: number;
  minAgeMs: number;
}

export function issueContactFormToken(
  secret: string,
  now: number = Date.now(),
  nonce: string = crypto.randomBytes(18).toString('base64url')
): IssuedContactFormToken {
  const expiresAt = now + CONTACT_FORM_TOKEN_TTL_MS;
  return {
    token: signPayload(secret, 'contact-form-token', { v: 1, iat: now, exp: expiresAt, nonce }),
    issuedAt: now,
    expiresAt,
    minAgeMs: CONTACT_FORM_MIN_AGE_MS
  };
}

export type ContactFormTokenStatus = 'ok' | 'invalid' | 'expired' | 'too_fast' | 'reused';

export interface ContactFormTokenCheck {
  status: ContactFormTokenStatus;
  nonceHash?: string;
  expiresAt?: number;
  retryAfterSec?: number;
}

export function verifyContactFormToken(
  secret: string,
  token: unknown,
  state: ContactGuardState,
  now: number = Date.now()
): ContactFormTokenCheck {
  const payload = verifySignedPayload(secret, 'contact-form-token', token);
  if (
    !payload || payload.v !== 1 ||
    typeof payload.iat !== 'number' || typeof payload.exp !== 'number' ||
    typeof payload.nonce !== 'string' || payload.nonce.length < 16 ||
    payload.exp <= payload.iat || payload.iat > now + 60_000
  ) {
    return { status: 'invalid' };
  }
  const nonceHash = hashGuardValue(secret, 'nonce', payload.nonce);
  if (payload.exp <= now) return { status: 'expired', nonceHash, expiresAt: payload.exp };
  if (state.usedFormNonces.some((entry) => entry.hash === nonceHash && entry.exp > now)) {
    return { status: 'reused', nonceHash, expiresAt: payload.exp };
  }
  const age = now - payload.iat;
  if (age < CONTACT_FORM_MIN_AGE_MS) {
    return {
      status: 'too_fast',
      nonceHash,
      expiresAt: payload.exp,
      retryAfterSec: Math.max(1, Math.ceil((CONTACT_FORM_MIN_AGE_MS - age) / 1000))
    };
  }
  return { status: 'ok', nonceHash, expiresAt: payload.exp };
}

export function consumeContactFormToken(state: ContactGuardState, check: ContactFormTokenCheck): void {
  if (!check.nonceHash || !check.expiresAt) return;
  if (!state.usedFormNonces.some((entry) => entry.hash === check.nonceHash)) {
    state.usedFormNonces.push({ hash: check.nonceHash, exp: check.expiresAt });
  }
}

export interface ContactChallengeQuestion {
  a: number;
  b: number;
  operator: '+' | '-';
}

export interface IssuedContactChallenge {
  token: string;
  question: ContactChallengeQuestion;
  expiresAt: number;
  nonceHash: string;
}

export function issueContactChallenge(
  secret: string,
  contentHash: string,
  now: number = Date.now(),
  random: () => number = () => crypto.randomInt(2, 10),
  nonce: string = crypto.randomBytes(18).toString('base64url')
): IssuedContactChallenge {
  let a = Math.max(2, Math.min(9, Math.floor(random())));
  let b = Math.max(2, Math.min(9, Math.floor(random())));
  const operator: '+' | '-' = crypto.randomInt(0, 2) === 0 ? '+' : '-';
  if (operator === '-' && b > a) [a, b] = [b, a];
  const answer = operator === '+' ? a + b : a - b;
  const expiresAt = now + CONTACT_CHALLENGE_TTL_MS;
  const token = signPayload(secret, 'contact-challenge', {
    v: 1,
    iat: now,
    exp: expiresAt,
    nonce,
    a,
    b,
    operator,
    contentHash,
    answerHash: hmac(secret, 'contact-challenge-answer', `${nonce}\0${answer}`)
  });
  return {
    token,
    question: { a, b, operator },
    expiresAt,
    nonceHash: hashGuardValue(secret, 'challenge', nonce)
  };
}

export type ContactChallengeStatus = 'ok' | 'invalid' | 'expired' | 'wrong' | 'reused' | 'exhausted' | 'content_mismatch';

export interface ContactChallengeCheck {
  status: ContactChallengeStatus;
  nonceHash?: string;
  expiresAt?: number;
  attempts?: number;
}

export function verifyContactChallenge(
  secret: string,
  token: unknown,
  answer: unknown,
  contentHash: string,
  state: ContactGuardState,
  now: number = Date.now()
): ContactChallengeCheck {
  const payload = verifySignedPayload(secret, 'contact-challenge', token);
  if (
    !payload || payload.v !== 1 ||
    typeof payload.exp !== 'number' || typeof payload.nonce !== 'string' ||
    typeof payload.a !== 'number' || typeof payload.b !== 'number' ||
    (payload.operator !== '+' && payload.operator !== '-') ||
    typeof payload.contentHash !== 'string' || typeof payload.answerHash !== 'string'
  ) {
    return { status: 'invalid' };
  }
  const nonceHash = hashGuardValue(secret, 'challenge', payload.nonce);
  const record = state.challenges.find((entry) => entry.hash === nonceHash);
  if (payload.exp <= now) return { status: 'expired', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
  if (record?.consumedAt) return { status: 'reused', nonceHash, expiresAt: payload.exp, attempts: record.attempts };
  if ((record?.attempts || 0) >= CONTACT_CHALLENGE_MAX_ATTEMPTS) {
    return { status: 'exhausted', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
  }
  if (!safeEqual(payload.contentHash, contentHash)) {
    return { status: 'content_mismatch', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
  }
  const normalizedAnswer = typeof answer === 'string' || typeof answer === 'number'
    ? String(answer).trim()
    : '';
  if (!/^-?\d{1,3}$/.test(normalizedAnswer)) {
    return { status: 'wrong', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
  }
  const expected = hmac(secret, 'contact-challenge-answer', `${payload.nonce}\0${Number(normalizedAnswer)}`);
  if (!safeEqual(expected, payload.answerHash)) {
    return { status: 'wrong', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
  }
  return { status: 'ok', nonceHash, expiresAt: payload.exp, attempts: record?.attempts || 0 };
}

export function recordContactChallengeAttempt(
  state: ContactGuardState,
  check: ContactChallengeCheck,
  consumed: boolean,
  now: number = Date.now()
): number {
  if (!check.nonceHash || !check.expiresAt) return 0;
  let record = state.challenges.find((entry) => entry.hash === check.nonceHash);
  if (!record) {
    record = { hash: check.nonceHash, exp: check.expiresAt, attempts: 0 };
    state.challenges.push(record);
  }
  if (!consumed) record.attempts += 1;
  if (consumed) record.consumedAt = now;
  return record.attempts;
}

export function normalizeContactText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/[^\s]+/g, ' url ')
    .replace(/[^\p{L}\p{N}@+]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function contactFingerprints(
  secret: string,
  email: string,
  subject: string,
  message: string
): { emailHash: string; contentHash: string; messageHash: string } {
  const normalizedEmail = email.trim().toLowerCase();
  return {
    emailHash: hashGuardValue(secret, 'email', normalizedEmail),
    contentHash: hashGuardValue(
      secret,
      'content',
      `${normalizedEmail}\0${normalizeContactText(subject)}\0${normalizeContactText(message)}`
    ),
    messageHash: hashGuardValue(
      secret,
      'message',
      `${normalizedEmail}\0${normalizeContactText(message)}`
    )
  };
}

const SHORTENER_DOMAINS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly',
  'cutt.ly', 'rebrand.ly', 'shorturl.at', 'rb.gy', 'tiny.cc'
]);

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com',
  'temp-mail.org', 'yopmail.com', 'throwawaymail.com', 'getnada.com'
]);

const MARKETING_PATTERNS: Array<[RegExp, string]> = [
  [/\b(seo|backlinks?|guest posts?|link building|website ranking|rank (?:your|higher)|increase (?:your )?traffic)\b/i, 'seo_marketing'],
  [/\b(crypto|bitcoin|forex|binary options?)\b.{0,40}\b(invest|profit|trading|returns?)\b/i, 'investment_spam'],
  [/\b(make money|earn \$?\d+|passive income|work from home|financial freedom)\b/i, 'money_spam'],
  [/\b(casino|betting|viagra|cialis|buy followers|instagram followers|telegram members)\b/i, 'commercial_spam'],
  [/\b(cheap loans?|loan offer|credit repair|debt relief)\b/i, 'loan_spam'],
  [/(تسويق|روابط خلفية|زيادة الزوار|اربح المال|استثمار العملات|كازينو|قروض سريعة)/i, 'arabic_marketing'],
  [/\b(suchmaschinenoptimierung|gastbeitrag|krypto[- ]?investition|online casino|schnellkredit)\b/i, 'german_marketing']
];

export interface ContactSpamScore {
  score: number;
  reasons: string[];
  linkCount: number;
}

export function scoreContactMessage(input: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): ContactSpamScore {
  const combined = `${input.subject}\n${input.message}`;
  const reasons: string[] = [];
  let score = 0;

  const urls = combined.match(/\b(?:https?:\/\/|www\.)[^\s<>()]+/gi) || [];
  const bareDomains = combined.match(/(?<![@\w.-])[a-z0-9-]+\.(?:com|net|org|io|co|info|biz|xyz|top|click|site|online)(?:\/[^\s<>()]*)?/gi) || [];
  // A URL already contains its domain; only add bare domains that are not part of a full URL.
  const extraDomains = bareDomains.filter((domain) => !urls.some((url) => url.toLowerCase().includes(domain.toLowerCase())));
  const linkCount = urls.length + extraDomains.length;
  if (linkCount === 3) { score += 25; reasons.push('three_links'); }
  else if (linkCount === 4) { score += 40; reasons.push('four_links'); }
  else if (linkCount >= 5) { score += 60; reasons.push('many_links'); }

  const domains = [...urls, ...extraDomains].map((value) => {
    const withoutProtocol = value.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    return withoutProtocol.split(/[/?#]/)[0].toLowerCase();
  });
  const shortenerCount = domains.filter((domain) => SHORTENER_DOMAINS.has(domain)).length;
  if (shortenerCount > 0) {
    score += Math.min(50, shortenerCount * 25);
    reasons.push('shortened_link');
  }

  if (/\b(?:https?:\/\/|www\.)/i.test(input.name) || /\b[a-z0-9-]+\.(?:com|net|org|io|xyz|top)\b/i.test(input.name)) {
    score += 30;
    reasons.push('url_in_name');
  }
  if (/\b(?:https?:\/\/|www\.)/i.test(input.subject)) {
    score += 15;
    reasons.push('url_in_subject');
  }

  let marketingPoints = 0;
  for (const [pattern, reason] of MARKETING_PATTERNS) {
    if (pattern.test(combined)) {
      marketingPoints += 20;
      reasons.push(reason);
    }
  }
  score += Math.min(60, marketingPoints);

  const emailDomain = input.email.trim().toLowerCase().split('@').pop() || '';
  if (DISPOSABLE_DOMAINS.has(emailDomain)) {
    score += 15;
    reasons.push('disposable_email');
  }

  const words = normalizeContactText(input.message).split(' ').filter(Boolean);
  if (words.length >= 12) {
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    const mostRepeated = Math.max(...counts.values());
    if (mostRepeated / words.length >= 0.35) {
      score += 20;
      reasons.push('repeated_words');
    }
  }
  if (/(.)\1{7,}/u.test(input.message)) {
    score += 15;
    reasons.push('repeated_characters');
  }
  const letters = input.message.match(/\p{L}/gu) || [];
  const upper = input.message.match(/\p{Lu}/gu) || [];
  if (letters.length >= 40 && upper.length / letters.length >= 0.75) {
    score += 15;
    reasons.push('excessive_caps');
  }
  if ((input.message.match(/!/g) || []).length >= 6) {
    score += 10;
    reasons.push('excessive_exclamation');
  }
  if (linkCount > 0 && words.length > 0 && words.length < 8) {
    score += 20;
    reasons.push('short_message_with_link');
  }

  return { score: Math.min(100, score), reasons: [...new Set(reasons)], linkCount };
}

export interface ContactGuardEvaluation {
  ipCount: number;
  emailCount: number;
  duplicate: boolean;
  hardLimit?: 'ip' | 'email';
  retryAfterSec?: number;
  challengeRequired: boolean;
  challengeReasons: string[];
}

function retryAfter(oldest: number, windowMs: number, now: number): number {
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}

export function evaluateContactGuard(
  state: ContactGuardState,
  hashes: { ipHash: string; emailHash: string; contentHash: string; messageHash: string },
  spamScore: number,
  now: number = Date.now()
): ContactGuardEvaluation {
  // Duplicates are remembered for the 7-day fingerprint check, but do not
  // consume the sender's normal-message allowance (e.g. an accidental resend).
  const counted = state.attempts.filter((attempt) => attempt.outcome === 'inbox' || attempt.outcome === 'spam');
  const ipAttempts = counted.filter((attempt) => attempt.ipHash === hashes.ipHash && now - attempt.at < CONTACT_IP_WINDOW_MS);
  const emailAttempts = counted.filter((attempt) => attempt.emailHash === hashes.emailHash && now - attempt.at < CONTACT_EMAIL_WINDOW_MS);
  const duplicate = state.attempts.some((attempt) =>
    now - attempt.at < CONTACT_DUPLICATE_WINDOW_MS &&
    (attempt.contentHash === hashes.contentHash || attempt.messageHash === hashes.messageHash)
  );

  let hardLimit: ContactGuardEvaluation['hardLimit'];
  let retryAfterSec: number | undefined;
  if (ipAttempts.length >= CONTACT_IP_LIMIT) {
    hardLimit = 'ip';
    retryAfterSec = retryAfter(Math.min(...ipAttempts.map((attempt) => attempt.at)), CONTACT_IP_WINDOW_MS, now);
  } else if (emailAttempts.length >= CONTACT_EMAIL_LIMIT) {
    hardLimit = 'email';
    retryAfterSec = retryAfter(Math.min(...emailAttempts.map((attempt) => attempt.at)), CONTACT_EMAIL_WINDOW_MS, now);
  }

  const challengeReasons: string[] = [];
  if (spamScore >= CONTACT_CHALLENGE_SCORE && spamScore < CONTACT_SPAM_SCORE) challengeReasons.push('content_score');
  if (ipAttempts.length >= 2) challengeReasons.push('rapid_ip_repeat');
  if (emailAttempts.length >= 1) challengeReasons.push('repeat_email');

  return {
    ipCount: ipAttempts.length,
    emailCount: emailAttempts.length,
    duplicate,
    hardLimit,
    retryAfterSec,
    challengeRequired: challengeReasons.length > 0,
    challengeReasons
  };
}

export function canSendContactNotification(state: ContactGuardState, now: number = Date.now()): boolean {
  return state.notifications.filter((at) => now - at < CONTACT_NOTIFICATION_WINDOW_MS).length < CONTACT_NOTIFICATION_LIMIT;
}

export function pruneContactGuardState(state: ContactGuardState, now: number = Date.now()): ContactGuardState {
  const attempts = state.attempts
    .filter((attempt) =>
      Number.isFinite(attempt.at) && now - attempt.at < CONTACT_DUPLICATE_WINDOW_MS &&
      typeof attempt.ipHash === 'string' && typeof attempt.emailHash === 'string' &&
      typeof attempt.contentHash === 'string' && typeof attempt.messageHash === 'string' &&
      (attempt.outcome === 'inbox' || attempt.outcome === 'spam' || attempt.outcome === 'duplicate')
    )
    .sort((a, b) => a.at - b.at)
    .slice(-MAX_GUARD_ATTEMPTS);
  const usedFormNonces = state.usedFormNonces
    .filter((entry) => typeof entry.hash === 'string' && Number.isFinite(entry.exp) && entry.exp > now)
    .slice(-MAX_USED_FORM_NONCES);
  const challenges = state.challenges
    .filter((entry) => typeof entry.hash === 'string' && Number.isFinite(entry.exp) && entry.exp > now)
    .slice(-MAX_CHALLENGES);
  const notifications = state.notifications
    .filter((at) => Number.isFinite(at) && now - at < CONTACT_NOTIFICATION_WINDOW_MS)
    .sort((a, b) => a - b)
    .slice(-CONTACT_NOTIFICATION_LIMIT);
  return { version: 1, attempts, usedFormNonces, challenges, notifications };
}

export function normalizeContactGuardState(value: unknown, now: number = Date.now()): ContactGuardState {
  if (!value || typeof value !== 'object') return emptyContactGuardState();
  const raw = value as Partial<ContactGuardState>;
  return pruneContactGuardState({
    version: 1,
    attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
    usedFormNonces: Array.isArray(raw.usedFormNonces) ? raw.usedFormNonces : [],
    challenges: Array.isArray(raw.challenges) ? raw.challenges : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : []
  }, now);
}

/**
 * Keeps inbox and quarantined messages in one newest-first file, but with
 * separate retention budgets so a spam flood cannot evict normal messages.
 */
export function retainContactMessages<T extends { status?: string }>(
  messages: T[],
  inboxLimit: number = CONTACT_INBOX_RETENTION,
  spamLimit: number = CONTACT_SPAM_RETENTION
): T[] {
  let inbox = 0;
  let spam = 0;
  return messages.filter((message) => {
    if (message.status === 'spam') {
      spam += 1;
      return spam <= spamLimit;
    }
    inbox += 1;
    return inbox <= inboxLimit;
  });
}
