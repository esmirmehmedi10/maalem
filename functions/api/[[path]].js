import {
  HttpError, json, readJson, str, optStr, int, optInt, oneOf, normEmail, normPhone, nowSec,
} from '../_lib/http.js';
import {
  hashPassword, checkPassword, loadUser, requireUser, startSession, endSession, rateLimit, sha256,
} from '../_lib/auth.js';
import { TRADES, CITIES, PAGE_SIZE, MAX_UPLOAD_BYTES } from '../_lib/constants.js';
import { hasContact } from '../_lib/contact.js';

const routes = [];
const route = (method, pattern, handler) => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), handler });
};

const first = (c, sql, ...args) => c.env.DB.prepare(sql).bind(...args).first();
const all = async (c, sql, ...args) => (await c.env.DB.prepare(sql).bind(...args).all()).results || [];
const run = (c, sql, ...args) => c.env.DB.prepare(sql).bind(...args).run();
const like = (s) => '%' + s.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
const page = (c) => Math.max(0, Math.min(500, parseInt(c.url.searchParams.get('page') || '0', 10) || 0));

const IMG_RE = /^u\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/;
function ownImage(c, key) {
  if (key === undefined || key === null || key === '') return null;
  if (typeof key !== 'string' || !IMG_RE.test(key) || !key.startsWith(`u/${c.user.id}/`)) {
    throw new HttpError(400, 'invalid_input');
  }
  return key;
}

function filterParam(c, name, list) {
  const v = c.url.searchParams.get(name);
  if (!v) return null;
  return list.includes(v) ? v : null;
}

// Free text must not carry a phone number, e-mail or link: contact goes through Maalem's buttons.
function clean(text) {
  if (hasContact(text)) throw new HttpError(400, 'no_contact');
  return text;
}

/* ---------- Pro subscription: tables, rules ---------- */

const DAY = 86400;
const BONUS_DAYS = 30; // first payment: one month added free, once per phone number
const FREE_PHOTOS = 3;
const PRO_PHOTOS = 30;
const PLANS = ['month', 'year'];
const PLAN_DAYS = { month: 30, year: 365 };
const prices = (c) => ({
  month: parseInt(c.env.PRO_PRICE_DH || '49', 10) || 49,
  year: parseInt(c.env.PRO_YEAR_PRICE_DH || '490', 10) || 490,
});

// Created on first use, so an existing database needs no manual step.
const BILLING_SQL = [
  `CREATE TABLE IF NOT EXISTS subscriptions (
     user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     pro_until  INTEGER NOT NULL DEFAULT 0,
     pay_code   TEXT UNIQUE,
     bonus_used INTEGER NOT NULL DEFAULT 0)`,
  // Survives account deletion: one free bonus month per phone number, ever.
  `CREATE TABLE IF NOT EXISTS bonus_claims (phone_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`,
  // "I have paid" notices from maalems, waiting for an admin to check the bank or agency.
  `CREATE TABLE IF NOT EXISTS payment_claims (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code TEXT NOT NULL, method TEXT NOT NULL,
     plan TEXT NOT NULL DEFAULT 'month', status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, handled_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_claims_status ON payment_claims(status, created_at)`,
  // Confirmed payments, kept even if the account is deleted.
  `CREATE TABLE IF NOT EXISTS payments (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code TEXT NOT NULL, plan TEXT NOT NULL,
     days INTEGER NOT NULL, amount INTEGER NOT NULL, admin_id TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  // Sign-ups waiting for the code sent by SMS or e-mail. The account is created only once the code is right.
  `CREATE TABLE IF NOT EXISTS pending_signups (
     ident TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL,
     code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)`,
  // Admin tools: suspended accounts, handled reports, one-time password reset links.
  `CREATE TABLE IF NOT EXISTS suspensions (
     user_id TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT '', admin_id TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reports_handled (
     report_id TEXT PRIMARY KEY, action TEXT NOT NULL, admin_id TEXT NOT NULL, handled_at INTEGER NOT NULL)`,
  // When the client last opened each of their requests: offers after that are "new".
  `CREATE TABLE IF NOT EXISTS job_seen (job_id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pw_resets (
     token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
];
let billingReady = null;
function ensureBilling(c) {
  billingReady ||= c.env.DB.batch(BILLING_SQL.map((q) => c.env.DB.prepare(q))).catch((e) => { billingReady = null; throw e; });
  return billingReady;
}

async function proUntil(c, userId) {
  const row = await first(c, 'SELECT pro_until FROM subscriptions WHERE user_id = ?', userId);
  return row?.pro_until || 0;
}
const isPro = async (c, userId) => (await proUntil(c, userId)) > nowSec();

const CODE_CHARS = 'ACDEFGHJKMNPQRTUVWXY34679';
async function payCode(c, userId) {
  const row = await first(c, 'SELECT pay_code FROM subscriptions WHERE user_id = ?', userId);
  if (row?.pay_code) return row.pay_code;
  for (let i = 0; i < 8; i++) {
    const bytes = crypto.getRandomValues(new Uint8Array(5));
    const code = 'MLM-' + [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
    try {
      await run(c, `INSERT INTO subscriptions(user_id, pay_code) VALUES(?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET pay_code = excluded.pay_code WHERE pay_code IS NULL`, userId, code);
      const again = await first(c, 'SELECT pay_code FROM subscriptions WHERE user_id = ?', userId);
      if (again?.pay_code) return again.pay_code;
    } catch { /* code taken: try another */ }
  }
  throw new HttpError(500, 'server');
}

function isAdmin(c) {
  if (!c.user || !c.env.ADMINS) return false;
  return String(c.env.ADMINS).split(',').map((x) => x.trim()).filter(Boolean).some((x) => {
    if (x.includes('@')) return c.user.email && x.toLowerCase() === c.user.email.toLowerCase();
    try { return normPhone(x) === c.user.phone; } catch { return false; }
  });
}
function requireAdmin(c) {
  requireUser(c);
  if (!isAdmin(c)) throw new HttpError(403, 'forbidden');
}

/* ---------- config ---------- */

route('GET', '/config', async (c) => ({
  googleClientId: c.env.GOOGLE_CLIENT_ID || null,
  phone: Boolean(c.env.TWILIO_ACCOUNT_SID || c.env.DEV_MODE === '1'),
  // Optional WhatsApp number for the help links (SUPPORT_WHATSAPP in wrangler.toml [vars]).
  support: supportNumber(c.env.SUPPORT_WHATSAPP),
  pro: { prices: prices(c), bonusDays: BONUS_DAYS, freePhotos: FREE_PHOTOS, proPhotos: PRO_PHOTOS },
  trades: TRADES,
  cities: CITIES,
}));

function supportNumber(v) {
  if (!v) return null;
  try { return normPhone(String(v)).slice(1); } catch { return null; }
}

// A sign-in identifier is either an email address or a phone number.
function readIdentifier(v) {
  const raw = str(v, { min: 5, max: 120 });
  return raw.includes('@') ? { email: normEmail(raw) } : { phone: normPhone(raw) };
}

/* ---------- auth ---------- */

const smsReady = (c) => Boolean(c.env.TWILIO_ACCOUNT_SID && c.env.TWILIO_AUTH_TOKEN && c.env.TWILIO_FROM);
const mailReady = (c) => Boolean(c.env.RESEND_API_KEY && c.env.MAIL_FROM);
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

route('POST', '/auth/register', async (c) => {
  await rateLimit(c, `reg:${c.ip}`, 10, 3600);
  const b = await readJson(c.request);
  const name = clean(str(b.name, { min: 2, max: 60 }));
  // Either an email or a phone number: many workers have no email they use.
  const { email = null, phone = null } = b.email !== undefined ? { email: normEmail(b.email) } : readIdentifier(b.phone ?? b.id);
  const password = str(b.password, { min: 8, max: 200, trim: false });
  if (email && await first(c, 'SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'email_taken');
  if (phone && await first(c, 'SELECT 1 FROM users WHERE phone = ?', phone)) throw new HttpError(409, 'phone_taken');
  const { hash, salt } = await hashPassword(password);

  // Check the number or address first when SMS or e-mail sending is set up (DEV_MODE returns the code instead).
  const dev = c.env.DEV_MODE === '1';
  const channel = phone ? (smsReady(c) || dev ? 'sms' : null) : (mailReady(c) || dev ? 'email' : null);
  if (channel) {
    const ident = email || phone;
    await rateLimit(c, `reg-code:${ident}`, 5, 3600);
    const code = newCode();
    await run(c,
      `INSERT INTO pending_signups(ident, name, email, phone, pw_hash, pw_salt, code_hash, expires_at, attempts) VALUES(?,?,?,?,?,?,?,?,0)
       ON CONFLICT(ident) DO UPDATE SET name = excluded.name, pw_hash = excluded.pw_hash, pw_salt = excluded.pw_salt,
         code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
      ident, name, email, phone, hash, salt, await sha256(`${ident}:${code}`), nowSec() + 900);
    if (dev) return { verify: channel, dev_code: code };
    if (channel === 'sms') await sendSms(c, phone, `Maalem: ${code}`);
    else await sendMail(c, email, `Maalem : ${code}`, mailText(code));
    return { verify: channel };
  }

  const id = crypto.randomUUID();
  await run(c, 'INSERT INTO users(id, name, email, phone, pw_hash, pw_salt, created_at) VALUES(?,?,?,?,?,?,?)',
    id, name, email, phone, hash, salt, nowSec());
  return startSession(c, id);
});

route('POST', '/auth/register/verify', async (c) => {
  const b = await readJson(c.request);
  const { email = null, phone = null } = readIdentifier(b.id);
  const ident = email || phone;
  const code = str(b.code, { min: 6, max: 6 });
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_input');
  const row = await first(c, 'SELECT * FROM pending_signups WHERE ident = ?', ident);
  if (!row || row.expires_at < nowSec()) throw new HttpError(400, 'otp_expired');
  if (row.attempts >= 5) throw new HttpError(429, 'rate_limited');
  if ((await sha256(`${ident}:${code}`)) !== row.code_hash) {
    await run(c, 'UPDATE pending_signups SET attempts = attempts + 1 WHERE ident = ?', ident);
    throw new HttpError(400, 'otp_invalid');
  }
  if (row.email && await first(c, 'SELECT 1 FROM users WHERE email = ?', row.email)) throw new HttpError(409, 'email_taken');
  if (row.phone && await first(c, 'SELECT 1 FROM users WHERE phone = ?', row.phone)) throw new HttpError(409, 'phone_taken');
  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO users(id, name, email, phone, pw_hash, pw_salt, created_at) VALUES(?,?,?,?,?,?,?)')
      .bind(id, row.name, row.email, row.phone, row.pw_hash, row.pw_salt, nowSec()),
    c.env.DB.prepare('DELETE FROM pending_signups WHERE ident = ?').bind(ident),
  ]);
  return startSession(c, id);
});

route('POST', '/auth/login', async (c) => {
  const b = await readJson(c.request);
  const ident = b.email !== undefined ? { email: normEmail(b.email) } : readIdentifier(b.id);
  const password = str(b.password, { min: 1, max: 200, trim: false });
  await rateLimit(c, `login:${c.ip}:${ident.email || ident.phone}`, 10, 900);
  const u = ident.email
    ? await first(c, 'SELECT id, pw_hash, pw_salt FROM users WHERE email = ?', ident.email)
    : await first(c, 'SELECT id, pw_hash, pw_salt FROM users WHERE phone = ?', ident.phone);
  const ok = await checkPassword(password, u?.pw_hash, u?.pw_salt);
  if (!u || !ok) throw new HttpError(401, 'bad_credentials');
  return startSession(c, u.id);
});

route('POST', '/auth/google', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID) throw new HttpError(501, 'google_failed');
  await rateLimit(c, `google:${c.ip}`, 30, 3600);
  const b = await readJson(c.request);
  const credential = str(b.credential, { min: 20, max: 4000 });
  const res = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
  if (!res.ok) throw new HttpError(401, 'google_failed');
  const t = await res.json();
  const issOk = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
  if (t.aud !== c.env.GOOGLE_CLIENT_ID || !issOk || Number(t.exp) < nowSec() || !t.sub
      || String(t.email_verified) !== 'true' || !t.email) {
    throw new HttpError(401, 'google_failed');
  }
  const email = String(t.email).toLowerCase();
  let u = await first(c, 'SELECT id FROM users WHERE google_sub = ?', t.sub);
  if (!u) u = await first(c, 'SELECT id FROM users WHERE email = ?', email);
  if (u) {
    await run(c, 'UPDATE users SET google_sub = ? WHERE id = ? AND google_sub IS NULL', t.sub, u.id);
    return startSession(c, u.id);
  }
  const id = crypto.randomUUID();
  const name = String(t.name || email.split('@')[0]).slice(0, 60);
  await run(c, 'INSERT INTO users(id, name, email, google_sub, created_at) VALUES(?,?,?,?,?)',
    id, name, email, t.sub, nowSec());
  return startSession(c, id);
});

async function sendSms(c, phone, text) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from } = c.env;
  if (!sid || !token || !from) throw new HttpError(501, 'phone_unavailable');
  const body = new URLSearchParams({ To: phone, From: from, Body: text });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${sid}:${token}`) },
    body,
  });
  if (!res.ok) {
    console.error('sms failed', res.status);
    throw new HttpError(502, 'phone_unavailable');
  }
}

// E-mail through Resend (https://resend.com): RESEND_API_KEY and MAIL_FROM, an address on a domain verified there.
const mailText = (code) => [
  `Votre code Maalem : ${code}`,
  `رمز Maalem الخاص بك: ${code}`,
  `Your Maalem code: ${code}`,
  '',
  'Valable 15 minutes. Si vous n’avez pas demandé ce code, ignorez cet e-mail.',
].join('\n');

async function sendMail(c, to, subject, text) {
  if (!mailReady(c)) throw new HttpError(501, 'mail_unavailable');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: c.env.MAIL_FROM, to: [to], subject, text }),
  });
  if (!res.ok) {
    console.error('mail failed', res.status);
    throw new HttpError(502, 'mail_unavailable');
  }
}

route('POST', '/auth/phone/start', async (c) => {
  const b = await readJson(c.request);
  const phone = normPhone(b.phone);
  await rateLimit(c, `otp-ip:${c.ip}`, 20, 3600);
  await rateLimit(c, `otp-phone:${phone}`, 5, 3600);
  const dev = c.env.DEV_MODE === '1';
  if (!dev && !c.env.TWILIO_ACCOUNT_SID) throw new HttpError(501, 'phone_unavailable');
  const code = newCode();
  await run(c,
    `INSERT INTO otp_codes(phone, code_hash, expires_at, attempts) VALUES(?,?,?,0)
     ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
    phone, await sha256(`${phone}:${code}`), nowSec() + 600);
  if (dev) return { ok: true, dev_code: code };
  await sendSms(c, phone, `Maalem: ${code}`);
  return { ok: true };
});

route('POST', '/auth/phone/verify', async (c) => {
  const b = await readJson(c.request);
  const phone = normPhone(b.phone);
  const code = str(b.code, { min: 6, max: 6 });
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_input');
  const row = await first(c, 'SELECT code_hash, expires_at, attempts FROM otp_codes WHERE phone = ?', phone);
  if (!row || row.expires_at < nowSec()) throw new HttpError(400, 'otp_expired');
  if (row.attempts >= 5) throw new HttpError(429, 'rate_limited');
  if ((await sha256(`${phone}:${code}`)) !== row.code_hash) {
    await run(c, 'UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ?', phone);
    throw new HttpError(400, 'otp_invalid');
  }
  let u = await first(c, 'SELECT id FROM users WHERE phone = ?', phone);
  if (!u) {
    if (b.name === undefined || b.name === '') return { needs_name: true }; // code stays valid
    const name = clean(str(b.name, { min: 2, max: 60 }));
    const id = crypto.randomUUID();
    await run(c, 'INSERT INTO users(id, name, phone, created_at) VALUES(?,?,?,?)', id, name, phone, nowSec());
    u = { id };
  }
  await run(c, 'DELETE FROM otp_codes WHERE phone = ?', phone);
  return startSession(c, u.id);
});

route('POST', '/auth/logout', async (c) => endSession(c));

/* ---------- me ---------- */

async function meBody(c) {
  if (!c.user) return { user: null };
  const profile = await first(c, 'SELECT * FROM profiles WHERE user_id = ?', c.user.id);
  const portfolio = profile
    ? await all(c, 'SELECT id, image_key, caption FROM portfolio WHERE user_id = ? ORDER BY created_at DESC', c.user.id)
    : [];
  const until = profile ? await proUntil(c, c.user.id) : 0;
  return {
    user: { id: c.user.id, name: c.user.name, email: c.user.email, phone: c.user.phone },
    profile,
    portfolio,
    pro: { active: until > nowSec(), until },
    isAdmin: isAdmin(c),
    // Offers on the client's open requests that arrived since they last opened them.
    newOffers: (await first(c, `SELECT COALESCE(SUM(${NEW_OFFERS}), 0) AS n FROM jobs j WHERE j.user_id = ? AND j.status = 'open'`, c.user.id)).n,
  };
}

route('GET', '/me', async (c) => meBody(c));

route('PUT', '/me', async (c) => {
  requireUser(c);
  const b = await readJson(c.request);
  await run(c, 'UPDATE users SET name = ? WHERE id = ?', clean(str(b.name, { min: 2, max: 60 })), c.user.id);
  return { ok: true };
});

route('PUT', '/profile', async (c) => {
  requireUser(c);
  const b = await readJson(c.request);
  const trade = oneOf(b.trade, TRADES);
  const city = oneOf(b.city, CITIES);
  const bio = clean(optStr(b.bio, { max: 600 }));
  const years = int(b.years ?? 0, { min: 0, max: 60 });
  const whatsapp = normPhone(b.whatsapp);
  const avatar = ownImage(c, b.avatar_key);
  const t = nowSec();
  await run(c,
    `INSERT INTO profiles(user_id, trade, city, bio, whatsapp, years, avatar_key, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET trade=excluded.trade, city=excluded.city, bio=excluded.bio,
       whatsapp=excluded.whatsapp, years=excluded.years, avatar_key=excluded.avatar_key, updated_at=excluded.updated_at`,
    c.user.id, trade, city, bio, whatsapp, years, avatar, t, t);
  return meBody(c);
});

route('POST', '/portfolio', async (c) => {
  requireUser(c);
  if (!(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', c.user.id))) throw new HttpError(403, 'need_profile');
  const b = await readJson(c.request);
  const key = ownImage(c, b.image_key);
  if (!key) throw new HttpError(400, 'invalid_input');
  const caption = clean(optStr(b.caption, { max: 120 }));
  const count = await first(c, 'SELECT COUNT(*) n FROM portfolio WHERE user_id = ?', c.user.id);
  const pro = await isPro(c, c.user.id);
  if (count.n >= PRO_PHOTOS) throw new HttpError(400, 'invalid_input');
  if (!pro && count.n >= FREE_PHOTOS) throw new HttpError(403, 'need_pro');
  const id = crypto.randomUUID();
  await run(c, 'INSERT INTO portfolio(id, user_id, image_key, caption, created_at) VALUES(?,?,?,?,?)',
    id, c.user.id, key, caption, nowSec());
  return { id };
});

route('DELETE', '/portfolio/:id', async (c) => {
  requireUser(c);
  const row = await first(c, 'SELECT image_key FROM portfolio WHERE id = ? AND user_id = ?', c.params[0], c.user.id);
  if (!row) throw new HttpError(404, 'not_found');
  await run(c, 'DELETE FROM portfolio WHERE id = ?', c.params[0]);
  await deleteImage(c, row.image_key);
  return { ok: true };
});

/* ---------- workers ---------- */

const RATING = `(SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.worker_id = p.user_id)`;
const RCOUNT = `(SELECT COUNT(*) FROM reviews r WHERE r.worker_id = p.user_id)`;

route('GET', '/workers', async (c) => {
  const trade = filterParam(c, 'trade', TRADES);
  const city = filterParam(c, 'city', CITIES);
  const q = (c.url.searchParams.get('q') || '').trim().slice(0, 40);
  const where = ['p.user_id NOT IN (SELECT user_id FROM suspensions)'];
  const args = [];
  if (trade) { where.push('p.trade = ?'); args.push(trade); }
  if (city) { where.push('p.city = ?'); args.push(city); }
  if (q) { where.push(`(u.name LIKE ? ESCAPE '\\' OR p.bio LIKE ? ESCAPE '\\')`); args.push(like(q), like(q)); }
  const p = page(c);
  const rows = await all(c,
    `SELECT p.user_id AS id, u.name, p.trade, p.city, p.years, p.verified, p.avatar_key,
            CASE WHEN COALESCE(s.pro_until, 0) > ? THEN 1 ELSE 0 END AS pro,
            ${RATING} AS rating, ${RCOUNT} AS review_count,
            (SELECT image_key FROM portfolio WHERE user_id = p.user_id ORDER BY created_at DESC LIMIT 1) AS cover,
            (SELECT COUNT(*) FROM portfolio WHERE user_id = p.user_id) AS photo_count
       FROM profiles p JOIN users u ON u.id = p.user_id LEFT JOIN subscriptions s ON s.user_id = p.user_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY pro DESC, p.verified DESC, review_count DESC, photo_count DESC, p.created_at DESC
      LIMIT ? OFFSET ?`,
    nowSec(), ...args, PAGE_SIZE + 1, p * PAGE_SIZE);
  return { items: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
});

route('GET', '/workers/:id', async (c) => {
  const id = c.params[0];
  const w = await first(c,
    `SELECT p.user_id AS id, u.name, p.trade, p.city, p.bio, p.years, p.verified, p.avatar_key,
            ${c.user ? 'p.whatsapp' : 'NULL'} AS whatsapp, ${RATING} AS rating, ${RCOUNT} AS review_count
       FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? AND p.user_id NOT IN (SELECT user_id FROM suspensions)`, id);
  if (!w) throw new HttpError(404, 'not_found');
  w.pro = await isPro(c, id);
  // A lapsed Pro keeps their photos stored, but the public page shows the free number.
  const portfolio = await all(c,
    'SELECT id, image_key, caption FROM portfolio WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', id, w.pro ? PRO_PHOTOS : FREE_PHOTOS);
  const reviews = await all(c,
    `SELECT r.id, r.rating, r.comment, r.created_at, u.name
       FROM reviews r JOIN users u ON u.id = r.user_id
      WHERE r.worker_id = ? ORDER BY r.created_at DESC LIMIT 30`, id);
  const mine = c.user ? await first(c, 'SELECT rating, comment FROM reviews WHERE worker_id = ? AND user_id = ?', id, c.user.id) : null;
  return { worker: w, portfolio, reviews, mine, isSelf: c.user?.id === id };
});

route('POST', '/workers/:id/reviews', async (c) => {
  requireUser(c);
  const id = c.params[0];
  if (id === c.user.id) throw new HttpError(403, 'forbidden');
  if (!(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', id))) throw new HttpError(404, 'not_found');
  await rateLimit(c, `review:${c.user.id}`, 10, 86400);
  const b = await readJson(c.request);
  const rating = int(b.rating, { min: 1, max: 5 });
  const comment = clean(optStr(b.comment, { max: 500 }));
  await run(c,
    `INSERT INTO reviews(id, worker_id, user_id, rating, comment, created_at) VALUES(?,?,?,?,?,?)
     ON CONFLICT(worker_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment`,
    crypto.randomUUID(), id, c.user.id, rating, comment, nowSec());
  return { ok: true };
});

/* ---------- jobs ---------- */

const NEW_OFFERS = `(SELECT COUNT(*) FROM offers o WHERE o.job_id = j.id
    AND o.created_at > COALESCE((SELECT seen_at FROM job_seen WHERE job_id = j.id), 0)
    AND o.user_id NOT IN (SELECT user_id FROM suspensions))`;
const JOB_COLS = `j.id, j.trade, j.city, j.title, j.budget, j.urgent, j.status, j.image_key, j.created_at,
  (SELECT COUNT(*) FROM offers o WHERE o.job_id = j.id) AS offers_count`;

route('GET', '/jobs', async (c) => {
  const trade = filterParam(c, 'trade', TRADES);
  const city = filterParam(c, 'city', CITIES);
  const where = [`j.status = 'open'`, 'j.user_id NOT IN (SELECT user_id FROM suspensions)'];
  const args = [];
  if (trade) { where.push('j.trade = ?'); args.push(trade); }
  if (city) { where.push('j.city = ?'); args.push(city); }
  const p = page(c);
  const rows = await all(c,
    `SELECT ${JOB_COLS} FROM jobs j WHERE ${where.join(' AND ')}
      ORDER BY j.urgent DESC, j.created_at DESC LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE + 1, p * PAGE_SIZE);
  return { items: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
});

route('POST', '/jobs', async (c) => {
  requireUser(c);
  await rateLimit(c, `job:${c.user.id}`, 20, 86400);
  const b = await readJson(c.request);
  const job = {
    id: crypto.randomUUID(),
    trade: oneOf(b.trade, TRADES),
    city: oneOf(b.city, CITIES),
    title: clean(str(b.title, { min: 4, max: 100 })),
    description: clean(optStr(b.description, { max: 1500 })),
    budget: optInt(b.budget, { min: 1, max: 10_000_000 }),
    urgent: b.urgent ? 1 : 0,
    image: ownImage(c, b.image_key),
  };
  await run(c,
    `INSERT INTO jobs(id, user_id, trade, city, title, description, budget, urgent, image_key, created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    job.id, c.user.id, job.trade, job.city, job.title, job.description, job.budget, job.urgent, job.image, nowSec());
  return { id: job.id };
});

route('GET', '/jobs/:id', async (c) => {
  const id = c.params[0];
  const job = await first(c,
    `SELECT ${JOB_COLS}, j.description, j.user_id AS owner_id, u.name AS owner_name
       FROM jobs j JOIN users u ON u.id = j.user_id WHERE j.id = ?`, id);
  if (!job || job.status === 'removed') throw new HttpError(404, 'not_found');
  const isOwner = c.user?.id === job.owner_id;
  let offers = [];
  let myOffer = null;
  let seenAt = null;
  if (isOwner) {
    seenAt = (await first(c, 'SELECT seen_at FROM job_seen WHERE job_id = ?', id))?.seen_at || 0;
    await run(c, `INSERT INTO job_seen(job_id, seen_at) VALUES(?, ?) ON CONFLICT(job_id) DO UPDATE SET seen_at = excluded.seen_at`, id, nowSec());
    offers = await all(c,
      `SELECT o.id, o.price, o.message, o.created_at, o.user_id AS worker_id, u.name, p.trade, p.city,
              p.verified, p.avatar_key, p.whatsapp,
              (SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.worker_id = o.user_id) AS rating
         FROM offers o JOIN users u ON u.id = o.user_id JOIN profiles p ON p.user_id = o.user_id
        WHERE o.job_id = ? AND o.user_id NOT IN (SELECT user_id FROM suspensions) ORDER BY o.price ASC, o.created_at ASC`, id);
  } else if (c.user) {
    myOffer = await first(c, 'SELECT id, price, message FROM offers WHERE job_id = ? AND user_id = ?', id, c.user.id);
  }
  const hasProfile = c.user ? Boolean(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', c.user.id)) : false;
  delete job.owner_id;
  const pro = hasProfile ? await isPro(c, c.user.id) : false;
  return { job, isOwner, offers, myOffer, seenAt, canOffer: Boolean(c.user) && hasProfile && !isOwner, hasProfile, isPro: pro };
});

route('POST', '/jobs/:id/offers', async (c) => {
  requireUser(c);
  const id = c.params[0];
  const job = await first(c, 'SELECT user_id, status FROM jobs WHERE id = ?', id);
  if (!job) throw new HttpError(404, 'not_found');
  if (job.user_id === c.user.id) throw new HttpError(403, 'own_job');
  if (job.status !== 'open') throw new HttpError(409, 'job_closed');
  if (!(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', c.user.id))) throw new HttpError(403, 'need_profile');
  // Answering clients' requests is what Pro pays for.
  if (!(await isPro(c, c.user.id))) throw new HttpError(403, 'need_pro');
  await rateLimit(c, `offer:${c.user.id}`, 50, 86400);
  const b = await readJson(c.request);
  const price = int(b.price, { min: 1, max: 10_000_000 });
  const message = clean(optStr(b.message, { max: 500 }));
  await run(c,
    `INSERT INTO offers(id, job_id, user_id, price, message, created_at) VALUES(?,?,?,?,?,?)
     ON CONFLICT(job_id, user_id) DO UPDATE SET price = excluded.price, message = excluded.message, created_at = excluded.created_at`,
    crypto.randomUUID(), id, c.user.id, price, message, nowSec());
  return { ok: true };
});

route('POST', '/jobs/:id/close', async (c) => {
  requireUser(c);
  const r = await run(c, `UPDATE jobs SET status = 'closed' WHERE id = ? AND user_id = ?`, c.params[0], c.user.id);
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  return { ok: true };
});

route('GET', '/my/jobs', async (c) => {
  requireUser(c);
  return { items: await all(c,
    `SELECT ${JOB_COLS}, ${NEW_OFFERS} AS new_offers FROM jobs j WHERE j.user_id = ? ORDER BY j.created_at DESC LIMIT 50`, c.user.id) };
});

route('GET', '/my/offers', async (c) => {
  requireUser(c);
  return { items: await all(c,
    `SELECT o.id, o.price, o.created_at, j.id AS job_id, j.title, j.trade, j.city, j.status
       FROM offers o JOIN jobs j ON j.id = o.job_id
      WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 50`, c.user.id) };
});

/* ---------- billing (maalems) ---------- */

async function requireWorker(c) {
  requireUser(c);
  const profile = await first(c, 'SELECT whatsapp FROM profiles WHERE user_id = ?', c.user.id);
  if (!profile) throw new HttpError(403, 'need_profile');
  return profile;
}
const phoneHashes = async (phones) =>
  Promise.all([...new Set(phones.filter(Boolean))].map((ph) => sha256('bonus:' + ph)));

// The free bonus month is given with the first payment, once per account and per phone number.
async function bonusAvailable(c, userId, phones) {
  const sub = await first(c, 'SELECT bonus_used FROM subscriptions WHERE user_id = ?', userId);
  if (sub?.bonus_used) return false;
  for (const hsh of await phoneHashes(phones)) {
    if (await first(c, 'SELECT 1 FROM bonus_claims WHERE phone_hash = ?', hsh)) return false;
  }
  return true;
}

route('GET', '/billing', async (c) => {
  const profile = await requireWorker(c);
  const code = await payCode(c, c.user.id);
  const sub = await first(c, 'SELECT pro_until FROM subscriptions WHERE user_id = ?', c.user.id);
  const pending = await first(c,
    `SELECT method, plan, created_at FROM payment_claims WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, c.user.id);
  const pay = {
    rib: c.env.PAY_RIB || null,
    bank: c.env.PAY_BANK || null,
    name: c.env.PAY_NAME || null,
  };
  return {
    code, prices: prices(c), planDays: PLAN_DAYS, bonusDays: BONUS_DAYS,
    pro: { active: (sub?.pro_until || 0) > nowSec(), until: sub?.pro_until || 0 },
    bonus: await bonusAvailable(c, c.user.id, [profile.whatsapp, c.user.phone]),
    pending, pay: pay.name ? pay : null,
  };
});

route('POST', '/billing/claim', async (c) => {
  await requireWorker(c);
  await rateLimit(c, `claim:${c.user.id}`, 5, 86400);
  const b = await readJson(c.request);
  const method = oneOf(b.method, ['bank', 'cash']);
  const plan = oneOf(b.plan || 'month', PLANS);
  const code = await payCode(c, c.user.id);
  await run(c, `INSERT INTO payment_claims(id, user_id, code, method, plan, created_at) VALUES(?,?,?,?,?,?)`,
    crypto.randomUUID(), c.user.id, code, method, plan, nowSec());
  return { ok: true, code };
});

/* ---------- admin: confirm payments ---------- */

const ADMIN_WORKER = `SELECT u.id, u.name, u.phone, u.email, p.whatsapp, p.trade, p.city, s.pay_code AS code, COALESCE(s.pro_until, 0) AS pro_until
  FROM users u JOIN profiles p ON p.user_id = u.id LEFT JOIN subscriptions s ON s.user_id = u.id`;

route('GET', '/admin/claims', async (c) => {
  requireAdmin(c);
  const claims = await all(c,
    `SELECT k.id, k.method, k.plan, k.created_at, k.code, w.* FROM payment_claims k
       JOIN (${ADMIN_WORKER}) w ON w.id = k.user_id
      WHERE k.status = 'pending' ORDER BY k.created_at ASC LIMIT 100`);
  const recent = await all(c,
    `SELECT y.code, y.plan, y.days, y.amount, y.created_at, u.name FROM payments y LEFT JOIN users u ON u.id = y.user_id
      ORDER BY y.created_at DESC LIMIT 20`);
  for (const w of claims) w.bonus = await bonusAvailable(c, w.id, [w.whatsapp, w.phone]);
  return { claims, recent, prices: prices(c), planDays: PLAN_DAYS, bonusDays: BONUS_DAYS };
});

route('GET', '/admin/lookup', async (c) => {
  requireAdmin(c);
  const q = (c.url.searchParams.get('q') || c.url.searchParams.get('code') || '').trim();
  let u = null;
  if (/^MLM-[A-Z0-9]{5}$/i.test(q)) u = await first(c, `${ADMIN_USER} WHERE s.pay_code = ?`, q.toUpperCase());
  else if (q.includes('@')) u = await first(c, `${ADMIN_USER} WHERE u.email = ?`, normEmail(q));
  else {
    let phone;
    try { phone = normPhone(q); } catch { throw new HttpError(400, 'invalid_input'); }
    u = await first(c, `${ADMIN_USER} WHERE u.phone = ? OR p.whatsapp = ? LIMIT 1`, phone, phone);
  }
  if (!u) throw new HttpError(404, 'not_found');
  if (u.is_worker) u.bonus = await bonusAvailable(c, u.id, [u.whatsapp, u.phone]);
  return { user: u, worker: u };
});

route('POST', '/admin/activate', async (c) => {
  requireAdmin(c);
  const b = await readJson(c.request);
  const code = str(b.code, { min: 9, max: 9 }).toUpperCase();
  const plan = oneOf(b.plan, PLANS);
  const sub = await first(c,
    `SELECT s.user_id, s.pro_until, u.phone, p.whatsapp FROM subscriptions s
       JOIN users u ON u.id = s.user_id LEFT JOIN profiles p ON p.user_id = s.user_id WHERE s.pay_code = ?`, code);
  if (!sub) throw new HttpError(404, 'not_found');
  const phones = [sub.whatsapp, sub.phone];
  const bonus = await bonusAvailable(c, sub.user_id, phones);
  const days = PLAN_DAYS[plan] + (bonus ? BONUS_DAYS : 0);
  const amount = prices(c)[plan];
  const t = nowSec();
  const until = Math.max(sub.pro_until || 0, t) + days * DAY;
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE subscriptions SET pro_until = ?, bonus_used = 1 WHERE user_id = ?').bind(until, sub.user_id),
    ...(bonus ? (await phoneHashes(phones)).map((hsh) =>
      c.env.DB.prepare('INSERT OR IGNORE INTO bonus_claims(phone_hash, created_at) VALUES(?, ?)').bind(hsh, t)) : []),
    c.env.DB.prepare('INSERT INTO payments(id, user_id, code, plan, days, amount, admin_id, created_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), sub.user_id, code, plan, days, amount, c.user.id, t),
    c.env.DB.prepare(`UPDATE payment_claims SET status = 'done', handled_at = ? WHERE user_id = ? AND status = 'pending'`).bind(t, sub.user_id),
  ]);
  return { ok: true, until, days, bonus };
});

route('POST', '/admin/claims/:id/reject', async (c) => {
  requireAdmin(c);
  const r = await run(c, `UPDATE payment_claims SET status = 'rejected', handled_at = ? WHERE id = ? AND status = 'pending'`, nowSec(), c.params[0]);
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  return { ok: true };
});

/* ---------- admin: overview, reports, accounts ---------- */

// Start of the current month in Morocco (UTC+1 most of the year; an hour off during Ramadan does not matter here).
function monthStart() {
  const d = new Date(Date.now() + 3600 * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000) - 3600;
}

const ADMIN_USER = `SELECT u.id, u.name, u.phone, u.email, u.created_at, p.whatsapp, p.trade, p.city, p.verified,
    CASE WHEN p.user_id IS NULL THEN 0 ELSE 1 END AS is_worker, s.pay_code AS code, COALESCE(s.pro_until, 0) AS pro_until,
    CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended
  FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN subscriptions s ON s.user_id = u.id
  LEFT JOIN suspensions x ON x.user_id = u.id`;

const OPEN_REPORTS = `SELECT r.* FROM reports r WHERE r.id NOT IN (SELECT report_id FROM reports_handled)`;

async function closeReports(c, action, where, ...args) {
  const rows = await all(c, `${OPEN_REPORTS} AND ${where}`, ...args);
  if (!rows.length) return;
  await c.env.DB.batch(rows.map((r) => c.env.DB.prepare(
    'INSERT OR IGNORE INTO reports_handled(report_id, action, admin_id, handled_at) VALUES(?,?,?,?)').bind(r.id, action, c.user.id, nowSec())));
}

route('GET', '/admin/overview', async (c) => {
  requireAdmin(c);
  const t = nowSec();
  const [pro, money, pending, reportsOpen, workers, users] = await Promise.all([
    first(c, 'SELECT COUNT(*) AS n FROM subscriptions WHERE pro_until > ?', t),
    first(c, 'SELECT COALESCE(SUM(amount), 0) AS n, COUNT(*) AS k FROM payments WHERE created_at >= ?', monthStart()),
    first(c, `SELECT COUNT(*) AS n FROM payment_claims WHERE status = 'pending'`),
    first(c, `SELECT COUNT(*) AS n FROM (SELECT DISTINCT target_type, target_id FROM (${OPEN_REPORTS}))`),
    first(c, 'SELECT COUNT(*) AS n FROM profiles'),
    first(c, 'SELECT COUNT(*) AS n FROM users'),
  ]);
  // Pro ending within 7 days, or ended in the last 7 days: worth a reminder on WhatsApp.
  const expiring = await all(c,
    `${ADMIN_USER} WHERE s.pro_until BETWEEN ? AND ? AND p.user_id IS NOT NULL ORDER BY s.pro_until ASC LIMIT 50`,
    t - 7 * DAY, t + 7 * DAY);
  const reports = await all(c, `${OPEN_REPORTS} ORDER BY r.created_at ASC LIMIT 50`);
  for (const r of reports) {
    const by = await first(c, 'SELECT name FROM users WHERE id = ?', r.user_id);
    r.by = by?.name || null;
    if (r.target_type === 'worker') {
      r.target = await first(c, `${ADMIN_USER} WHERE u.id = ?`, r.target_id);
      r.photos = r.target ? await all(c, 'SELECT id, image_key, caption FROM portfolio WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', r.target_id) : [];
    } else {
      r.target = await first(c,
        `SELECT j.id, j.title, j.description, j.status, j.image_key, j.user_id, u.name AS owner_name
           FROM jobs j JOIN users u ON u.id = j.user_id WHERE j.id = ?`, r.target_id);
    }
  }
  return {
    stats: { pro: pro.n, month: money.n, monthPayments: money.k, pending: pending.n, reports: reportsOpen.n, workers: workers.n, users: users.n },
    expiring, reports, now: t,
  };
});

route('POST', '/admin/reports/:id/dismiss', async (c) => {
  requireAdmin(c);
  const r = await first(c, `${OPEN_REPORTS} AND r.id = ?`, c.params[0]);
  if (!r) throw new HttpError(404, 'not_found');
  await run(c, 'INSERT INTO reports_handled(report_id, action, admin_id, handled_at) VALUES(?,?,?,?)', r.id, 'dismissed', c.user.id, nowSec());
  return { ok: true };
});

route('POST', '/admin/jobs/:id/remove', async (c) => {
  requireAdmin(c);
  const r = await run(c, `UPDATE jobs SET status = 'removed' WHERE id = ?`, c.params[0]);
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  await closeReports(c, 'removed', `r.target_type = 'job' AND r.target_id = ?`, c.params[0]);
  return { ok: true };
});

route('DELETE', '/admin/portfolio/:id', async (c) => {
  requireAdmin(c);
  const row = await first(c, 'SELECT image_key FROM portfolio WHERE id = ?', c.params[0]);
  if (!row) throw new HttpError(404, 'not_found');
  await run(c, 'DELETE FROM portfolio WHERE id = ?', c.params[0]);
  await deleteImage(c, row.image_key);
  return { ok: true };
});

async function adminTarget(c) {
  const u = await first(c, 'SELECT id FROM users WHERE id = ?', c.params[0]);
  if (!u) throw new HttpError(404, 'not_found');
  return u.id;
}

route('POST', '/admin/users/:id/suspend', async (c) => {
  requireAdmin(c);
  const id = await adminTarget(c);
  if (id === c.user.id) throw new HttpError(403, 'forbidden');
  const b = await readJson(c.request);
  const reason = optStr(b.reason, { max: 300 });
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO suspensions(user_id, reason, admin_id, created_at) VALUES(?,?,?,?)').bind(id, reason, c.user.id, nowSec()),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    c.env.DB.prepare(`UPDATE jobs SET status = 'removed' WHERE user_id = ? AND status = 'open'`).bind(id),
  ]);
  await closeReports(c, 'suspended',
    `((r.target_type = 'worker' AND r.target_id = ?) OR (r.target_type = 'job' AND r.target_id IN (SELECT id FROM jobs WHERE user_id = ?)))`, id, id);
  return { ok: true };
});

route('POST', '/admin/users/:id/unsuspend', async (c) => {
  requireAdmin(c);
  const id = await adminTarget(c);
  await run(c, 'DELETE FROM suspensions WHERE user_id = ?', id);
  return { ok: true };
});

route('POST', '/admin/users/:id/verify', async (c) => {
  requireAdmin(c);
  const b = await readJson(c.request);
  const r = await run(c, 'UPDATE profiles SET verified = ? WHERE user_id = ?', b.verified ? 1 : 0, c.params[0]);
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  return { ok: true, verified: Boolean(b.verified) };
});

// A one-time link, valid 24 hours, that the admin sends on WhatsApp to someone who forgot their password.
route('POST', '/admin/users/:id/reset-link', async (c) => {
  requireAdmin(c);
  const id = await adminTarget(c);
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM pw_resets WHERE user_id = ? OR expires_at < ?').bind(id, nowSec()),
    c.env.DB.prepare('INSERT INTO pw_resets(token_hash, user_id, expires_at) VALUES(?,?,?)').bind(await sha256(token), id, nowSec() + DAY),
  ]);
  return { url: `${c.url.origin}/#/reset/${token}`, expires: nowSec() + DAY };
});

route('POST', '/auth/reset', async (c) => {
  await rateLimit(c, `reset:${c.ip}`, 10, 3600);
  const b = await readJson(c.request);
  const token = str(b.token, { min: 20, max: 100 });
  const password = str(b.password, { min: 8, max: 200, trim: false });
  const row = await first(c, 'SELECT user_id, expires_at FROM pw_resets WHERE token_hash = ?', await sha256(token));
  if (!row || row.expires_at < nowSec()) throw new HttpError(400, 'reset_expired');
  const { hash, salt } = await hashPassword(password);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ? WHERE id = ?').bind(hash, salt, row.user_id),
    c.env.DB.prepare('DELETE FROM pw_resets WHERE user_id = ?').bind(row.user_id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
  ]);
  return startSession(c, row.user_id);
});

/* ---------- reports ---------- */

route('POST', '/report', async (c) => {
  requireUser(c);
  await rateLimit(c, `report:${c.user.id}`, 20, 86400);
  const b = await readJson(c.request);
  const type = oneOf(b.type, ['worker', 'job']);
  const target = str(b.id, { min: 36, max: 36 });
  const reason = str(b.reason, { min: 3, max: 300 });
  await run(c, 'INSERT INTO reports(id, user_id, target_type, target_id, reason, created_at) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(), c.user.id, type, target, reason, nowSec());
  return { ok: true };
});

/* ---------- images ---------- */

route('PUT', '/upload', async (c) => {
  requireUser(c);
  await rateLimit(c, `upload:${c.user.id}`, 100, 86400);
  if (c.request.headers.get('content-type') !== 'image/jpeg') throw new HttpError(415, 'upload_failed');
  const declared = Number(c.request.headers.get('content-length') || 0);
  if (declared > MAX_UPLOAD_BYTES) throw new HttpError(413, 'upload_failed');
  const data = await c.request.arrayBuffer();
  const bytes = new Uint8Array(data);
  if (bytes.length < 200 || bytes.length > MAX_UPLOAD_BYTES
      || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new HttpError(400, 'upload_failed');
  }
  const key = `u/${c.user.id}/${crypto.randomUUID()}.jpg`;
  await putImage(c, key, bytes);
  return { key };
});

// Photos go to R2 when a BUCKET binding exists, otherwise into the D1 "images" table.
function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

async function putImage(c, key, bytes) {
  if (c.env.BUCKET) {
    await c.env.BUCKET.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
    return;
  }
  await run(c, 'INSERT INTO images(key, user_id, data, created_at) VALUES(?,?,?,?)',
    key, c.user.id, toBase64(bytes), nowSec());
}

async function deleteImage(c, key) {
  if (c.env.BUCKET) await c.env.BUCKET.delete(key);
  else await run(c, 'DELETE FROM images WHERE key = ?', key);
}

async function serveImage(c, key) {
  if (!IMG_RE.test(key)) throw new HttpError(404, 'not_found');
  let body;
  if (c.env.BUCKET) {
    const obj = await c.env.BUCKET.get(key);
    if (!obj) throw new HttpError(404, 'not_found');
    body = obj.body;
  } else {
    const row = await first(c, 'SELECT data FROM images WHERE key = ?', key);
    if (!row) throw new HttpError(404, 'not_found');
    body = Uint8Array.from(atob(row.data), (ch) => ch.charCodeAt(0));
  }
  return new Response(body, {
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}

/* ---------- entry point ---------- */

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url);
  const method = request.method;
  const c = {
    request, env, url, params: [], user: null,
    ip: request.headers.get('cf-connecting-ip') || 'local',
  };
  try {
    const path = '/' + [].concat(params.path || []).join('/');

    if (method !== 'GET' && method !== 'HEAD') {
      // Blocks cross-site form posts: browsers cannot add this header cross-origin without a preflight.
      const origin = request.headers.get('origin');
      if (request.headers.get('x-requested-with') !== 'maalem' || (origin && origin !== url.origin)) {
        throw new HttpError(403, 'forbidden');
      }
    }

    await loadUser(c);
    await ensureBilling(c);

    if (method === 'GET' && path.startsWith('/img/')) return await serveImage(c, path.slice(5));

    for (const r of routes) {
      if (r.method !== method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      c.params = m.slice(1).map(decodeURIComponent);
      const out = await r.handler(c);
      return out instanceof Response ? out : json(out);
    }
    throw new HttpError(404, 'not_found');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}
