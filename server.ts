import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import fs from 'fs';
import crypto from 'crypto';
import {
  safeEqual, escapeHtml, EMAIL_PATTERN, sanitizeTelegramToken, isBotUserAgent, hasVisitConsent,
  describeUserAgent, countryFlag, cleanText,
  createSessionTokens, createRateLimiter, detectImageType, orphanedUploads,
  parseContributionCalendar, truncateText
} from './backend/utils';
import type { ContributionCalendar } from './src/types';
import {
  CONTACT_CHALLENGE_MAX_ATTEMPTS, CONTACT_FORM_MIN_AGE_MS, CONTACT_FORM_TOKEN_TTL_MS,
  CONTACT_SPAM_SCORE, canSendContactNotification, consumeContactFormToken,
  contactFingerprints, emptyContactGuardState, evaluateContactGuard,
  hashGuardValue, issueContactChallenge, issueContactFormToken,
  normalizeContactGuardState, pruneContactGuardState, recordContactChallengeAttempt,
  retainContactMessages, scoreContactMessage, verifyContactChallenge,
  verifyContactFormToken, type ContactGuardState
} from './backend/contactGuard';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3300;

app.disable('x-powered-by');
// Behind Docker / reverse proxy: use the real client IP for rate limiting
app.set('trust proxy', 1);

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    // HTTPS only (Cloudflare terminates TLS). No includeSubDomains: the demo subdomains are managed separately.
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    // Enforced policy. Set CSP_REPORT_ONLY=true to fall back to report-only while debugging.
    res.setHeader(
      process.env.CSP_REPORT_ONLY === 'true' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; " +
      "font-src 'self' data:; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; " +
      "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'"
    );
  }
  next();
});

// Large bodies only where really needed (admin-only routes); small limit everywhere else.
// The public contact form gets a much tighter limit than the general API.
app.use('/api/contact', express.json({ limit: '16kb' }));
app.use('/api/upload-image', express.json({ limit: '8mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  return next(err);
});

// ---------------------------------------------------------------------------
// Security helpers: rate limiting + signed admin session tokens
// ---------------------------------------------------------------------------
const limiter = createRateLimiter();

// Client IP for rate limiting. Behind Cloudflare, set TRUST_CLOUDFLARE_HEADERS=true to use CF-Connecting-IP.
// Only enable it when port 3300 is NOT reachable directly from the internet (otherwise the header can be spoofed).
function clientIp(req: express.Request): string {
  if (process.env.TRUST_CLOUDFLARE_HEADERS === 'true') {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.trim()) return cf.trim();
  }
  return req.ip || 'unknown';
}

function rateLimit(name: string, max: number, windowMs: number): express.RequestHandler {
  return (req, res, next) => {
    const result = limiter.check(`${name}:${clientIp(req)}`, max, windowMs);
    if (!result.ok) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    next();
  };
}
const rateCleanup = setInterval(() => limiter.cleanup(), 10 * 60 * 1000) as unknown as { unref?: () => void };
rateCleanup.unref?.();

// Secret used to sign admin session tokens. Set SESSION_SECRET (or ADMIN_PASSWORD) in .env.
// If neither is set, a random secret is generated at boot (sessions end on restart).
const SESSION_SECRET =
  process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

const sessions = createSessionTokens(SESSION_SECRET, SESSION_TTL_MS);
const signAdminToken = (): string => sessions.sign();
const isValidAdminToken = (token: string | undefined): boolean => sessions.verify(token);

function bearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
}

const requireAdmin: express.RequestHandler = (req, res, next) => {
  if (isValidAdminToken(bearerToken(req))) return next();
  res.status(401).json({ error: 'Unauthorized' });
};

// In-memory store for dynamic Admin OTP passcodes (valid for 10 minutes)
// A code is burned after a few wrong guesses, whatever IP they come from, so it cannot be brute-forced.
const ADMIN_OTP_MAX_FAILURES = 5;
let activeAdminOTP: { code: string; expiresAt: number; failures: number } | null = null;

// Helper to sanitize Telegram Bot Token if full API URL was provided
// API: Generate Random OTP Passcode and send via Telegram & Email
app.post('/api/request-otp', rateLimit('request-otp', 3, 15 * 60 * 1000), async (req, res) => {
  try {
    const generatedPin = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
    activeAdminOTP = { code: generatedPin, expiresAt, failures: 0 };

    console.log('[ADMIN OTP] A new one-time code was generated (expires in 10 minutes).');

    const dispatchedTo: string[] = [];
    const alertText = `🔐 AMRO PORTFOLIO - CMS ADMIN PASSCODE\n\nYour 1-Time Security Passcode is: ${generatedPin}\n\nValid for 10 minutes. If you did not request this code, please ignore this message.`;

    // 1. Try sending via Telegram
    const rawBotToken = process.env.TELEGRAM_BOT_TOKEN || '';
    const botToken = sanitizeTelegramToken(rawBotToken);
    const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
    let telegramError = '';

    if (botToken && chatId) {
      try {
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: alertText })
        });
        const tgData = await tgRes.json();
        if (tgRes.ok && tgData.ok) {
          dispatchedTo.push('Telegram');
          console.log(`[TELEGRAM SUCCESS] OTP sent to chat_id: ${chatId}`);
        } else {
          telegramError = tgData.description || 'Failed to send message via Telegram';
          console.error(`[TELEGRAM FAIL] API returned: ${telegramError}`);
        }
      } catch (tgErr: any) {
        telegramError = tgErr.message || 'Network error connecting to Telegram API';
        console.error('Telegram OTP send error:', tgErr);
      }
    } else {
      telegramError = 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing in .env';
    }

    // 2. Try sending via Nodemailer / SMTP Email
    const smtpUser = (process.env.SMTP_USER || '').trim();
    const smtpPass = (process.env.SMTP_PASS || process.env.EMAIL_APP_PASSWORD || '').trim();
    const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpPort = parseInt(process.env.SMTP_PORT || '587');
    const emailTo = (process.env.EMAIL_ALERT_ADDRESS || smtpUser || 'info@amrodev.com').trim();
    let emailError = '';

    if (smtpUser && smtpPass) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass }
        });

        await transporter.sendMail({
          from: process.env.EMAIL_FROM || smtpUser,
          to: emailTo,
          subject: '🔐 Amro Portfolio - Dynamic Admin Passcode',
          text: alertText,
          html: `<div style="font-family: Arial, sans-serif; padding: 24px; border-radius: 12px; background: #0f172a; color: #ffffff; max-w: 500px;"><h2 style="color: #d97706; margin-top: 0;">🔐 Security Passcode Request</h2><p style="font-size: 15px; color: #cbd5e1;">Your single-use passcode to access the Admin Control Panel is:</p><div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #f59e0b; background: #1e293b; padding: 16px; border-radius: 8px; text-align: center; margin: 20px 0; font-family: monospace;">${generatedPin}</div><p style="font-size: 12px; color: #94a3b8;">This code is valid for 10 minutes. If you did not request this, please ignore this email.</p></div>`
        });
        // This reply is public: name the channel only, never the address
        dispatchedTo.push('Email');
        console.log(`[EMAIL SUCCESS] OTP email delivered to: ${emailTo}`);
      } catch (mailErr: any) {
        emailError = mailErr.message || 'SMTP delivery failed';
        console.error('Email OTP send error:', mailErr);
      }
    } else {
      emailError = 'SMTP_USER or SMTP_PASS missing in .env';
    }

    let statusMsg = '';
    if (dispatchedTo.length > 0) {
      statusMsg = `✅ OTP Code sent successfully to: ${dispatchedTo.join(' & ')}`;
    } else {
      statusMsg = '⚠️ Could not deliver the code: neither Telegram nor email is configured correctly on the server.';
    }

    return res.json({ 
      success: true, 
      codeSent: dispatchedTo.length > 0, 
      channels: dispatchedTo,
      message: statusMsg
    });
  } catch (err: any) {
    console.error('Error generating OTP:', err);
    return res.status(500).json({ error: 'Failed to generate OTP passcode' });
  }
});

// API: Secure Server-Side Admin Authentication Check
app.post('/api/verify-admin', rateLimit('verify-admin', 10, 15 * 60 * 1000), (req, res) => {
  const inputCode = String(req.body?.code ?? '').trim();
  // No built-in fallback password: the static password only works if ADMIN_PASSWORD is set in .env
  const configuredPassword = (process.env.ADMIN_PASSWORD || '').trim();

  const isStaticValid = configuredPassword.length > 0 && safeEqual(inputCode, configuredPassword);
  const isOTPValid =
    !!activeAdminOTP && Date.now() < activeAdminOTP.expiresAt && safeEqual(inputCode, activeAdminOTP.code);

  if (isStaticValid || isOTPValid) {
    if (isOTPValid) activeAdminOTP = null; // one-time use
    console.log(`[ADMIN AUTH] Admin unlocked via ${isOTPValid ? 'one-time code' : 'password'}`);
    return res.json({ success: true, token: signAdminToken() });
  }
  if (activeAdminOTP && ++activeAdminOTP.failures >= ADMIN_OTP_MAX_FAILURES) activeAdminOTP = null;
  console.warn('[ADMIN AUTH] Failed unlock attempt');
  return res.status(401).json({ success: false, error: 'Invalid passcode or expired code' });
});

// API: Dispatch Real Telegram Alert
app.post('/api/notify-telegram', requireAdmin, async (req, res) => {
  try {
    const botToken = sanitizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN || '');
    const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
    const message = req.body.message;

    if (!botToken || !chatId || !message) {
      return res.status(400).json({ error: 'Missing Telegram botToken, chatId, or message content. Please configure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.' });
    }

    const telegramUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const response = await fetch(telegramUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML'
      })
    });

    const result = await response.json();
    if (!result.ok) {
      throw new Error(result.description || 'Telegram API returned an error.');
    }

    res.json({ success: true, description: 'Telegram message sent successfully!' });
  } catch (error: any) {
    console.error('Error sending Telegram notification:', error);
    res.status(500).json({ error: error.message || 'Failed to dispatch Telegram message.' });
  }
});

// Data persistence directory setup
const dataDir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const portfolioStorePath = path.join(dataDir, 'portfolio-store.json');
const messagesStorePath = path.join(dataDir, 'messages-store.json');
const contactGuardStorePath = path.join(dataDir, 'contact-guard.json');

// Persistent contact anti-spam state. It contains only HMAC hashes and
// timestamps (never a raw visitor IP or e-mail address) and lives in data/,
// which is gitignored and on the persistent Docker volume in production.
function readContactGuardState(now: number = Date.now()): ContactGuardState {
  try {
    if (fs.existsSync(contactGuardStorePath)) {
      return normalizeContactGuardState(JSON.parse(fs.readFileSync(contactGuardStorePath, 'utf-8')), now);
    }
  } catch { /* unreadable guard state: start clean rather than breaking the form */ }
  return emptyContactGuardState();
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf-8');
  fs.renameSync(temporaryPath, filePath);
}

function writeContactGuardState(state: ContactGuardState, now: number = Date.now()): void {
  writeJsonAtomic(contactGuardStorePath, pruneContactGuardState(state, now));
}

// API: Get Persisted Portfolio Data
app.get('/api/portfolio', (req, res) => {
  try {
    if (fs.existsSync(portfolioStorePath)) {
      const raw = fs.readFileSync(portfolioStorePath, 'utf-8');
      const data = JSON.parse(raw);
      // Public visitors never receive integration secrets or the private alert address
      if (!isValidAdminToken(bearerToken(req)) && data && data.integrations) {
        data.integrations = { ...data.integrations, telegramBotToken: '', telegramChatId: '', emailAlertAddress: '' };
      }
      return res.json(data);
    }
    return res.json(null);
  } catch (err: any) {
    console.error('Error reading portfolio store:', err);
    return res.status(500).json({ error: 'Failed to read portfolio store' });
  }
});

// API: Save / Persist Portfolio Data
app.post('/api/portfolio', requireAdmin, (req, res) => {
  try {
    const d = req.body;
    const valid =
      d && typeof d === 'object' &&
      typeof d.name === 'string' && d.name.trim().length > 0 &&
      typeof d.portraitImage === 'string' && d.portraitImage.length > 0 &&
      Array.isArray(d.experiences) && Array.isArray(d.projects) &&
      Array.isArray(d.education) && Array.isArray(d.skills);
    if (!valid) {
      return res.status(400).json({ error: 'Invalid portfolio data payload' });
    }

    // Credentials live in .env only; never persist them in the JSON store
    d.integrations = { ...(d.integrations || {}), telegramBotToken: '', telegramChatId: '' };

    const previous = readStoredPortfolio();
    writeJsonAtomic(portfolioStorePath, d);

    // Remove admin-uploaded images that are no longer used anywhere (replaced photos, deleted projects)
    if (previous) {
      for (const file of orphanedUploads(previous, d)) {
        try { fs.unlinkSync(path.join(process.cwd(), 'src', 'assets', 'images', file)); } catch { /* already gone */ }
      }
    }
    console.log('[PORTFOLIO SYNC] Successfully persisted portfolio changes to disk!');
    return res.json({ success: true, message: 'Portfolio data saved successfully' });
  } catch (err: any) {
    console.error('Error saving portfolio store:', err);
    return res.status(500).json({ error: 'Failed to save portfolio store' });
  }
});

// API: Reset Portfolio to Default
app.post('/api/reset-portfolio', requireAdmin, (req, res) => {
  try {
    // Only the content is reset: the alert switches are settings and must survive.
    // A store without a name is ignored by the page, which then shows the default content.
    const integrations = readStoredPortfolio()?.integrations;
    if (integrations) writeJsonAtomic(portfolioStorePath, { integrations });
    else if (fs.existsSync(portfolioStorePath)) fs.unlinkSync(portfolioStorePath);
    return res.json({ success: true, message: 'Portfolio reset to default successfully' });
  } catch (err: any) {
    console.error('Error resetting portfolio store:', err);
    return res.status(500).json({ error: 'Failed to reset portfolio store' });
  }
});

// API: Get Persisted Messages
app.get('/api/messages', requireAdmin, (req, res) => {
  try {
    if (fs.existsSync(messagesStorePath)) {
      const raw = fs.readFileSync(messagesStorePath, 'utf-8');
      return res.json(JSON.parse(raw));
    }
    return res.json([]);
  } catch (err: any) {
    console.error('Error reading messages store:', err);
    return res.status(500).json({ error: 'Failed to read messages store' });
  }
});

// API: Save Persisted Messages
function readMessages(): any[] {
  try {
    if (fs.existsSync(messagesStorePath)) {
      const parsed = JSON.parse(fs.readFileSync(messagesStorePath, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* unreadable store: treat as empty */ }
  return [];
}

// Mark one message as read (does not touch messages that arrived in the meantime)
app.patch('/api/messages/:id/read', requireAdmin, (req, res) => {
  const msgs = readMessages();
  const idx = msgs.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Message not found' });
  msgs[idx] = { ...msgs[idx], isRead: true };
  writeJsonAtomic(messagesStorePath, msgs);
  return res.json({ success: true });
});

// Delete one message
app.delete('/api/messages/:id', requireAdmin, (req, res) => {
  const msgs = readMessages();
  const next = msgs.filter((m) => m.id !== req.params.id);
  if (next.length === msgs.length) return res.status(404).json({ error: 'Message not found' });
  writeJsonAtomic(messagesStorePath, next);
  return res.json({ success: true });
});

// Move a quarantined message back to the normal inbox (false-positive recovery)
app.patch('/api/messages/:id/not-spam', requireAdmin, (req, res) => {
  const msgs = readMessages();
  const idx = msgs.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Message not found' });
  msgs[idx] = { ...msgs[idx], status: 'inbox', isRead: false };
  writeJsonAtomic(messagesStorePath, retainContactMessages(msgs));
  return res.json({ success: true });
});

// Which server-side integrations are configured (booleans only, never the secrets)
app.get('/api/integrations-status', requireAdmin, (req, res) => {
  res.json({
    telegram: !!(sanitizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN || '') && (process.env.TELEGRAM_CHAT_ID || '').trim()),
    email: !!((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || process.env.EMAIL_APP_PASSWORD || '').trim())
  });
});


// ---------------------------------------------------------------------------
// Stored portfolio helpers (integration flags, uploaded-image bookkeeping)
// ---------------------------------------------------------------------------
function readStoredPortfolio(): any | null {
  try {
    if (fs.existsSync(portfolioStorePath)) return JSON.parse(fs.readFileSync(portfolioStorePath, 'utf-8'));
  } catch { /* unreadable store: treat as empty */ }
  return null;
}

// Defaults mirror src/data.ts. Secrets (bot token, chat id, SMTP) come from .env only.
function readIntegrations() {
  const i = readStoredPortfolio()?.integrations || {};
  return {
    telegramEnabled: i.telegramEnabled === true,
    emailEnabled: i.emailEnabled !== false,
    emailAlertAddress: typeof i.emailAlertAddress === 'string' ? i.emailAlertAddress.trim() : '',
    visitAlertsEnabled: i.visitAlertsEnabled === true
  };
}

// Telegram refuses texts over 4096 characters; this leaves room for name, e-mail, subject and labels.
// The full message is always in the CMS inbox.
const TELEGRAM_MESSAGE_CHARS = 3500;

async function sendServerTelegram(html: string): Promise<void> {
  const botToken = sanitizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN || '');
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!botToken || !chatId) return;
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML' })
    });
    if (!response.ok) console.error(`Telegram alert rejected: HTTP ${response.status}`);
  } catch (err) {
    console.error('Telegram alert failed');
  }
}

async function sendServerEmail(subject: string, body: string, toOverride?: string): Promise<void> {
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || process.env.EMAIL_APP_PASSWORD || '').trim();
  const to = (toOverride || process.env.EMAIL_ALERT_ADDRESS || smtpUser).trim();
  if (!smtpUser || !smtpPass || !to) return;
  try {
    const smtpPort = parseInt(process.env.SMTP_PORT || '587');
    const transporter = nodemailer.createTransport({
      host: (process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass }
    });
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || smtpUser,
      to,
      subject,
      text: body
    });
  } catch (err) {
    console.error('Email alert failed');
  }
}


// ---------------------------------------------------------------------------
// Contact form anti-spam (fully self-hosted; no third-party challenge service)
// ---------------------------------------------------------------------------
// The browser first fetches a signed, single-use form token. It must be at
// least CONTACT_FORM_MIN_AGE_MS old when submitted, which stops direct POSTs
// and instant bot submissions without showing anything to a normal visitor.
app.get('/api/contact-token', rateLimit('contact-token', 30, 60 * 60 * 1000), (_req, res) => {
  const issued = issueContactFormToken(SESSION_SECRET);
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    success: true,
    formToken: issued.token,
    minAgeMs: issued.minAgeMs,
    expiresInMs: CONTACT_FORM_TOKEN_TTL_MS
  });
});

const CONTACT_ALLOWED_FIELDS = new Set([
  'name', 'email', 'subject', 'message', 'website',
  'formToken', 'challengeToken', 'challengeAnswer'
]);

function publicContactMessage(message: any) {
  // Never tell the submitter whether a message was quarantined or deduplicated.
  return {
    id: message.id,
    name: message.name,
    email: message.email,
    subject: message.subject,
    message: message.message,
    date: message.date,
    isRead: message.isRead
  };
}

// Contact form: appends one message server-side (visitors can never read or overwrite the inbox).
// The in-memory limiter is only a coarse abuse bound; the persistent guard
// below enforces 3/hour per IP and 2/day per e-mail across restarts.
app.post('/api/contact', rateLimit('contact', 10, 60 * 60 * 1000), async (req, res) => {
  try {
    if (!req.is('application/json')) {
      return res.status(415).json({ success: false, code: 'unsupported_media_type', error: 'Content-Type must be application/json.' });
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ success: false, code: 'invalid_body', error: 'Invalid request body.' });
    }
    const unknownFields = Object.keys(body).filter((field) => !CONTACT_ALLOWED_FIELDS.has(field));
    if (unknownFields.length > 0) {
      return res.status(400).json({ success: false, code: 'unexpected_field', error: 'Unexpected field in request body.' });
    }
    for (const field of CONTACT_ALLOWED_FIELDS) {
      if (body[field] !== undefined && typeof body[field] !== 'string' && typeof body[field] !== 'number') {
        return res.status(400).json({ success: false, code: 'invalid_field_type', error: 'Invalid field type.' });
      }
    }
    if (['name', 'email', 'subject', 'message', 'website', 'formToken', 'challengeToken'].some(
      (field) => body[field] !== undefined && typeof body[field] !== 'string'
    )) {
      return res.status(400).json({ success: false, code: 'invalid_field_type', error: 'Invalid field type.' });
    }

    // Honeypot: real visitors never fill this hidden field. Pretend success so bots learn nothing.
    if (String(body.website ?? '').trim()) {
      return res.json({ success: true, message: { id: 'ok', isRead: true } });
    }

    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim();
    const subject = String(body.subject ?? '').trim() || 'Direct Inquiry';
    const message = String(body.message ?? '').trim();

    if (
      !name || name.length > 100 ||
      !email || email.length > 150 || !EMAIL_PATTERN.test(email) ||
      subject.length > 150 ||
      !message || message.length > 4000
    ) {
      return res.status(400).json({
        success: false,
        code: 'invalid_message',
        error: 'Please provide a valid name, email and message within the allowed lengths.'
      });
    }

    const now = Date.now();
    const state = readContactGuardState(now);
    const formCheck = verifyContactFormToken(SESSION_SECRET, body.formToken, state, now);
    if (formCheck.status === 'too_fast') {
      res.setHeader('Retry-After', String(formCheck.retryAfterSec || 1));
      return res.status(429).json({
        success: false,
        code: 'form_too_fast',
        retryAfterSec: formCheck.retryAfterSec || 1,
        error: 'Please wait a moment before sending.'
      });
    }
    if (formCheck.status !== 'ok') {
      return res.status(400).json({
        success: false,
        code: 'form_token_invalid',
        error: 'The form has expired. Please try sending again.'
      });
    }

    const fingerprints = contactFingerprints(SESSION_SECRET, email, subject, message);
    const hashes = {
      ipHash: hashGuardValue(SESSION_SECRET, 'ip', clientIp(req)),
      ...fingerprints
    };
    const scored = scoreContactMessage({ name, email, subject, message });
    const evaluation = evaluateContactGuard(state, hashes, scored.score, now);

    const issueFreshFormToken = () => issueContactFormToken(SESSION_SECRET).token;
    const challengePayload = (challenge: ReturnType<typeof issueContactChallenge>) => ({
      challengeToken: challenge.token,
      challenge: challenge.question,
      challengeExpiresInMs: Math.max(0, challenge.expiresAt - Date.now())
    });

    // Exact/near-exact repeats get a success-shaped answer, but are neither
    // stored again nor announced. The form token is consumed.
    if (evaluation.duplicate) {
      consumeContactFormToken(state, formCheck);
      state.attempts.push({ ...hashes, at: now, outcome: 'duplicate' });
      writeContactGuardState(state, now);
      return res.json({
        success: true,
        message: publicContactMessage({
          id: 'ok', name, email, subject, message,
          date: new Date(now).toISOString().replace('T', ' ').substring(0, 16),
          isRead: true
        })
      });
    }

    if (evaluation.hardLimit) {
      // Do not consume the token for a hard limit; the client fetches a fresh
      // one for a later attempt and the visitor keeps their typed message.
      res.setHeader('Retry-After', String(evaluation.retryAfterSec || 60));
      return res.status(429).json({
        success: false,
        code: 'contact_rate_limited',
        retryAfterSec: evaluation.retryAfterSec || 60,
        error: 'Too many messages. Please try again later or email me directly.'
      });
    }

    const isSpam = scored.score >= CONTACT_SPAM_SCORE;

    // Medium suspicion or a rapid repeat gets a small local arithmetic
    // challenge. High-scoring content is quarantined directly below.
    if (!isSpam && evaluation.challengeRequired) {
      const hasChallenge = typeof body.challengeToken === 'string' && body.challengeToken.length > 0;
      if (!hasChallenge) {
        const challenge = issueContactChallenge(SESSION_SECRET, fingerprints.contentHash);
        consumeContactFormToken(state, formCheck);
        writeContactGuardState(state, now);
        return res.status(409).json({
          success: false,
          code: 'challenge_required',
          formToken: issueFreshFormToken(),
          minAgeMs: CONTACT_FORM_MIN_AGE_MS,
          ...challengePayload(challenge),
          error: 'Please answer the short check and send again.'
        });
      }

      const challengeCheck = verifyContactChallenge(
        SESSION_SECRET,
        body.challengeToken,
        body.challengeAnswer,
        fingerprints.contentHash,
        state,
        now
      );
      if (challengeCheck.status !== 'ok') {
        const attempts = challengeCheck.status === 'wrong'
          ? recordContactChallengeAttempt(state, challengeCheck, false, now)
          : (challengeCheck.attempts || 0);
        consumeContactFormToken(state, formCheck);
        writeContactGuardState(state, now);
        const exhausted = attempts >= CONTACT_CHALLENGE_MAX_ATTEMPTS ||
          challengeCheck.status === 'expired' || challengeCheck.status === 'reused' ||
          challengeCheck.status === 'content_mismatch' || challengeCheck.status === 'invalid';
        const replacement = exhausted
          ? issueContactChallenge(SESSION_SECRET, fingerprints.contentHash)
          : null;
        return res.status(400).json({
          success: false,
          code: 'challenge_invalid',
          formToken: issueFreshFormToken(),
          minAgeMs: CONTACT_FORM_MIN_AGE_MS,
          ...(replacement
            ? challengePayload(replacement)
            : { challengeToken: body.challengeToken }),
          error: 'That answer was not correct. Please try the check again.'
        });
      }
      recordContactChallengeAttempt(state, challengeCheck, true, now);
    }

    const newMsg = {
      id: `msg-${now}-${crypto.randomBytes(3).toString('hex')}`,
      name,
      email,
      subject,
      message,
      date: new Date(now).toISOString().replace('T', ' ').substring(0, 16),
      isRead: isSpam,
      status: isSpam ? 'spam' : 'inbox',
      spamScore: scored.score,
      spamReasons: scored.reasons
    };

    const existing = readMessages();
    writeJsonAtomic(messagesStorePath, retainContactMessages([newMsg, ...existing]));

    consumeContactFormToken(state, formCheck);
    state.attempts.push({ ...hashes, at: now, outcome: isSpam ? 'spam' : 'inbox' });

    const integ = readIntegrations();
    const telegramConfigured = integ.telegramEnabled &&
      !!sanitizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN || '') &&
      !!(process.env.TELEGRAM_CHAT_ID || '').trim();
    const emailConfigured = integ.emailEnabled &&
      !!(process.env.SMTP_USER || '').trim() &&
      !!(process.env.SMTP_PASS || process.env.EMAIL_APP_PASSWORD || '').trim();
    const shouldNotify = !isSpam && (telegramConfigured || emailConfigured) &&
      canSendContactNotification(state, now);
    if (shouldNotify) state.notifications.push(now);
    writeContactGuardState(state, now);

    if (shouldNotify) {
      await Promise.all([
        telegramConfigured
          ? sendServerTelegram(
              `✉️ <b>New Contact Form Submission</b>\n\n<b>From:</b> ${escapeHtml(name)}\n<b>Email:</b> ${escapeHtml(email)}\n<b>Subject:</b> ${escapeHtml(subject)}\n<b>Message:</b>\n<i>${escapeHtml(truncateText(message, TELEGRAM_MESSAGE_CHARS))}</i>`
            )
          : Promise.resolve(),
        emailConfigured
          ? sendServerEmail(
              `Portfolio Contact: ${subject}`,
              `New inquiry received:\n\nName: ${name}\nEmail: ${email}\nSubject: ${subject}\nMessage:\n${message}`,
              integ.emailAlertAddress
            )
          : Promise.resolve()
      ]);
    }

    return res.json({ success: true, message: publicContactMessage(newMsg) });
  } catch (err) {
    console.error('Contact form error');
    return res.status(500).json({ success: false, code: 'contact_failed', error: 'Failed to send message' });
  }
});

// GitHub profile numbers + yearly contribution calendar, fetched server-side and cached for 15 minutes.
// Avoids the 60 requests/hour per-visitor limit of the unauthenticated API and keeps visitor IPs private.
// The calendar comes from the public fragment github.com serves for profile pages, so it needs no token
// and shows exactly what a visitor sees on the profile.
// Optional: GITHUB_TOKEN in .env (read-only, no scopes needed) raises the server's own API limit to 5000/hour.
const GITHUB_TTL_MS = 15 * 60 * 1000;
const GITHUB_RETRY_MS = 60 * 1000; // after a failed fetch, try again soon instead of showing gaps for 15 minutes
let githubCache: { expiresAt: number; username: string; payload: { user: any; calendar: ContributionCalendar | null } } | null = null;

function githubUsername(): string {
  const url = String(readStoredPortfolio()?.socials?.github || '');
  const candidate = url.split('/').filter(Boolean).pop() || '';
  return /^[A-Za-z0-9-]{1,39}$/.test(candidate) ? candidate : 'amr88nzzal';
}

function isValidGitHubToken(token?: string): boolean {
  if (!token) return false;
  const t = token.trim();
  if (!t) return false;
  const lower = t.toLowerCase();
  if (lower.includes('dummy') || lower.includes('fake') || lower.includes('example') || lower.includes('your_') || lower.length < 20) {
    return false;
  }
  return true;
}

async function fetchGithubUser(username: string) {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'amrodev-portfolio'
  };
  const url = `https://api.github.com/users/${username}`;
  const signal = () => AbortSignal.timeout(8000);
  const token = process.env.GITHUB_TOKEN;
  let response = await fetch(url, {
    headers: isValidGitHubToken(token) ? { ...headers, Authorization: `Bearer ${token!.trim()}` } : headers,
    signal: signal()
  });
  // A rejected token must not break the section: retry as a public request
  if ((response.status === 401 || response.status === 403) && isValidGitHubToken(token)) {
    console.warn('GitHub token was rejected (401/403), retrying as public unauthenticated request...');
    response = await fetch(url, { headers, signal: signal() });
  }
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);
  const user = await response.json();
  // Send only what the page displays
  return { followers: user.followers, created_at: user.created_at, location: user.location };
}

async function fetchGithubCalendar(username: string): Promise<ContributionCalendar> {
  const response = await fetch(`https://github.com/users/${username}/contributions`, {
    // The day counts are parsed from English tooltips
    headers: { Accept: 'text/html', 'Accept-Language': 'en', 'User-Agent': 'amrodev-portfolio' },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`GitHub contributions ${response.status}`);
  const calendar = parseContributionCalendar(await response.text());
  if (!calendar) throw new Error('GitHub contributions: unexpected page format');
  return calendar;
}

app.get('/api/github', rateLimit('github', 60, 60 * 60 * 1000), async (req, res) => {
  const username = githubUsername();
  const previous = githubCache?.username === username ? githubCache : null;
  if (previous && Date.now() < previous.expiresAt) {
    return res.json(previous.payload);
  }
  const [user, calendar] = await Promise.allSettled([fetchGithubUser(username), fetchGithubCalendar(username)]);
  for (const result of [user, calendar]) {
    if (result.status === 'rejected') console.warn('GitHub fetch notice:', (result.reason as Error).message);
  }
  // The two sources fail independently; keep the last good copy of whichever failed
  const payload = {
    user: user.status === 'fulfilled' ? user.value : previous?.payload.user ?? null,
    calendar: calendar.status === 'fulfilled' ? calendar.value : previous?.payload.calendar ?? null
  };
  const complete = user.status === 'fulfilled' && calendar.status === 'fulfilled';
  githubCache = { expiresAt: Date.now() + (complete ? GITHUB_TTL_MS : GITHUB_RETRY_MS), username, payload };
  return res.json(payload);
});

// Optional visit alert (once per hour per IP, only if enabled in the CMS and the visitor consented).
// Location comes from Cloudflare headers only (no third-party IP lookup):
// CF-IPCountry is always sent; city/region need Cloudflare's "Add visitor location headers" Managed Transform.
// Pings without explicit consent (old open tabs, direct calls) are dropped before the rate limit,
// so they neither send an alert nor use up the hourly slot of a visitor who agrees later.
app.post('/api/visit', (req, res, next) => {
  if (!hasVisitConsent(req.body)) return res.json({ success: true });
  next();
}, rateLimit('visit', 1, 60 * 60 * 1000), async (req, res) => {
  try {
    const ua = req.headers['user-agent'];
    if (!isBotUserAgent(ua) && readIntegrations().visitAlertsEnabled) {
      const header = (name: string) => cleanText(decodeHeader(req.headers[name]), 80);
      const body = req.body || {};
      const lang = ['en', 'ar', 'de'].includes(body.lang) ? body.lang : 'en';
      const { browser, os, device } = describeUserAgent(ua);

      // Only the details the visitor agreed to share in the privacy settings
      const allowDevice = body.consent?.device === true;
      const allowLocation = body.consent?.location === true;
      const country = header('cf-ipcountry');
      const place = [header('cf-ipcity'), header('cf-region'), country].filter(Boolean).join(', ');
      const referrer = cleanText(body.referrer, 200);
      const lines: Array<[string, string]> = [
        ['🕒 Time', new Date().toLocaleString('en-GB', { timeZone: 'Europe/Berlin' }) + ' (Berlin)'],
        ['🌍 Location', allowLocation ? `${countryFlag(country)} ${place || 'Unknown'}`.trim() : ''],
        ['🌐 IP', allowLocation ? clientIp(req) : ''],
        ['💻 Device', allowDevice ? `${device} · ${os} · ${browser}` : ''],
        ['🖥 Screen', allowDevice ? cleanText(body.screen, 20) : ''],
        ['🕰 Timezone', allowDevice ? cleanText(body.timezone, 60) : ''],
        ['🗣 Browser languages', allowDevice ? cleanText(body.languages, 60) || header('accept-language') : ''],
        ['🔤 Site language', lang],
        ['🔗 Came from', referrer || 'Direct / unknown'],
        ['📣 Campaign', cleanText(body.utm, 150)],
        ['📄 Page', cleanText(body.page, 150)],
        ['🔒 Shared', `visit${allowDevice ? ' + device' : ''}${allowLocation ? ' + location/IP' : ''}`],
      ];
      const text = lines
        .filter(([, value]) => value)
        .map(([label, value]) => `<b>${label}:</b> ${escapeHtml(value)}`)
        .join('\n');
      await sendServerTelegram(`👁 <b>New Portfolio Visit</b>\n\n${text}`);
    }
    return res.json({ success: true });
  } catch {
    return res.json({ success: true });
  }
});

/** Cloudflare sends some location headers URL-encoded (e.g. "M%C3%BCnchen"). */
function decodeHeader(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value || '';
  try { return decodeURIComponent(raw); } catch { return raw; }
}

// API: Send Email Alert (via SMTP Nodemailer or Logger)
app.post('/api/notify-email', requireAdmin, async (req, res) => {
  try {
    const to = req.body.to || process.env.EMAIL_ALERT_ADDRESS || process.env.SMTP_USER;
    const subject = req.body.subject;
    const body = req.body.body;

    if (!to || !subject || !body) {
      return res.status(400).json({ error: 'Missing to address, subject, or message body.' });
    }

    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_APP_PASSWORD;
    const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
    const smtpPort = parseInt(process.env.SMTP_PORT || '587');

    if (smtpUser && smtpPass) {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass
        }
      });

      await transporter.sendMail({
        from: process.env.EMAIL_FROM || smtpUser,
        to,
        subject,
        text: body,
        html: `<div style="font-family: Arial, sans-serif; padding: 20px; border-radius: 8px; background: #f9fafb;"><h2 style="color: #1e3a8a;">${escapeHtml(subject)}</h2><p style="font-size: 15px; color: #374151; white-space: pre-wrap;">${escapeHtml(body)}</p></div>`
      });

      console.log(`[SMTP EMAIL SENT] Successfully delivered to ${to}`);
      return res.json({ success: true, description: 'Email delivered successfully via SMTP!' });
    } else {
      console.log('--- EMAIL ALERTS DISPATCH LOG (SMTP not configured) ---');
      console.log(`To: ${to}`);
      console.log(`Subject: ${subject}`);
      console.log(`Body: ${body}`);
      console.log('-------------------------------------------------------');
      return res.json({ 
        success: true, 
        description: 'Email notification logged. Configure SMTP_USER and SMTP_PASS in .env for direct email sending.' 
      });
    }
  } catch (error: any) {
    console.error('Error sending Email notification:', error);
    res.status(500).json({ error: error.message || 'Failed to dispatch Email notification.' });
  }
});

// API: Upload custom image from device
app.post('/api/upload-image', requireAdmin, async (req, res) => {
  try {
    const { base64Data, fileName } = req.body;
    if (!base64Data) {
      return res.status(400).json({ error: 'No image data provided' });
    }

    if (typeof base64Data !== 'string' || base64Data.length > 7 * 1024 * 1024) {
      return res.status(413).json({ error: 'Image too large (max ~5 MB)' });
    }
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(base64Data)) {
      return res.status(400).json({ error: 'Only PNG, JPEG, WEBP or GIF images are allowed' });
    }

    const buffer = Buffer.from(base64Data.slice(base64Data.indexOf(',') + 1), 'base64');
    if (buffer.length < 100 || buffer.length > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'Image must be between 100 bytes and 5 MB' });
    }

    // Trust the file's real signature, not the declared MIME type
    const extension = detectImageType(buffer);
    if (!extension) {
      return res.status(400).json({ error: 'File content is not a valid PNG, JPEG, WEBP or GIF image' });
    }

    const cleanFileName = `user_upload_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${extension}`;
    const targetDir = path.join(process.cwd(), 'src', 'assets', 'images');
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const targetPath = path.join(targetDir, cleanFileName);
    fs.writeFileSync(targetPath, buffer);

    const imageUrl = `/src/assets/images/${cleanFileName}`;
    console.log(`[IMAGE UPLOAD] Saved custom profile photo to: ${targetPath}`);

    return res.json({ success: true, imageUrl, message: 'Image uploaded successfully' });
  } catch (err: any) {
    console.error('Image upload error:', err);
    return res.status(500).json({ error: 'Failed to upload image: ' + err.message });
  }
});

// Serve custom uploaded assets statically
const uploadsDir = path.join(process.cwd(), 'src', 'assets', 'images');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/src/assets/images', express.static(uploadsDir, {
  // Admin uploads have unique names -> cache forever; other files may be replaced by hand -> always revalidate
  setHeaders: (res, filePath) => {
    if (path.basename(filePath).startsWith('user_upload_')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
}));

// Serve public assets (PDF CVs, icons, etc.)
const publicStaticDir = path.join(process.cwd(), 'public');
if (!fs.existsSync(publicStaticDir)) {
  fs.mkdirSync(publicStaticDir, { recursive: true });
}
app.use(express.static(publicStaticDir));

// Serve static files or Vite middleware
if (process.env.NODE_ENV === 'production') {
  // Vite names build files with a content hash -> safe to cache for a year; index.html must always be re-checked
  app.use('/assets', express.static(path.join(__dirname, 'dist', 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(path.join(__dirname, 'dist'), { index: false, setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  // Unknown API routes answer in JSON
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // The site is a single page (sections and the CMS use #hash links), so only "/" exists.
  // Other paths still show the page but answer 404, so search engines don't index them as duplicates.
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    const isHome = req.path === '/' || req.path === '/index.html';
    res.status(isHome ? 200 : 404).sendFile(path.join(__dirname, 'dist', 'index.html'));
  });
} else {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa'
  });
  app.use(vite.middlewares);
}

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
