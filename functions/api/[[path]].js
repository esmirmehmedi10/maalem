import {
  HttpError, json, readJson, str, optStr, int, optInt, oneOf, normEmail, normPhone, nowSec,
} from '../_lib/http.js';
import {
  hashPassword, checkPassword, loadUser, requireUser, startSession, endSession, rateLimit, sha256,
} from '../_lib/auth.js';
import { TRADES, CITIES, PAGE_SIZE, MAX_UPLOAD_BYTES } from '../_lib/constants.js';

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

/* ---------- config ---------- */

route('GET', '/config', async (c) => ({
  googleClientId: c.env.GOOGLE_CLIENT_ID || null,
  phone: Boolean(c.env.TWILIO_ACCOUNT_SID || c.env.DEV_MODE === '1'),
  // Optional WhatsApp number for the help links (SUPPORT_WHATSAPP in wrangler.toml [vars]).
  support: supportNumber(c.env.SUPPORT_WHATSAPP),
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

route('POST', '/auth/register', async (c) => {
  await rateLimit(c, `reg:${c.ip}`, 10, 3600);
  const b = await readJson(c.request);
  const name = str(b.name, { min: 2, max: 60 });
  // Either an email or a phone number: many workers have no email they use.
  const { email = null, phone = null } = b.email !== undefined ? { email: normEmail(b.email) } : readIdentifier(b.phone ?? b.id);
  const password = str(b.password, { min: 8, max: 200, trim: false });
  if (email && await first(c, 'SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'email_taken');
  if (phone && await first(c, 'SELECT 1 FROM users WHERE phone = ?', phone)) throw new HttpError(409, 'phone_taken');
  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID();
  await run(c, 'INSERT INTO users(id, name, email, phone, pw_hash, pw_salt, created_at) VALUES(?,?,?,?,?,?,?)',
    id, name, email, phone, hash, salt, nowSec());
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

route('POST', '/auth/phone/start', async (c) => {
  const b = await readJson(c.request);
  const phone = normPhone(b.phone);
  await rateLimit(c, `otp-ip:${c.ip}`, 20, 3600);
  await rateLimit(c, `otp-phone:${phone}`, 5, 3600);
  const dev = c.env.DEV_MODE === '1';
  if (!dev && !c.env.TWILIO_ACCOUNT_SID) throw new HttpError(501, 'phone_unavailable');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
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
    const name = str(b.name, { min: 2, max: 60 });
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
  return {
    user: { id: c.user.id, name: c.user.name, email: c.user.email, phone: c.user.phone },
    profile,
    portfolio,
  };
}

route('GET', '/me', async (c) => meBody(c));

route('PUT', '/me', async (c) => {
  requireUser(c);
  const b = await readJson(c.request);
  await run(c, 'UPDATE users SET name = ? WHERE id = ?', str(b.name, { min: 2, max: 60 }), c.user.id);
  return { ok: true };
});

route('PUT', '/profile', async (c) => {
  requireUser(c);
  const b = await readJson(c.request);
  const trade = oneOf(b.trade, TRADES);
  const city = oneOf(b.city, CITIES);
  const bio = optStr(b.bio, { max: 600 });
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
  const caption = optStr(b.caption, { max: 120 });
  const count = await first(c, 'SELECT COUNT(*) n FROM portfolio WHERE user_id = ?', c.user.id);
  if (count.n >= 30) throw new HttpError(400, 'invalid_input');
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
  const where = [];
  const args = [];
  if (trade) { where.push('p.trade = ?'); args.push(trade); }
  if (city) { where.push('p.city = ?'); args.push(city); }
  if (q) { where.push(`(u.name LIKE ? ESCAPE '\\' OR p.bio LIKE ? ESCAPE '\\')`); args.push(like(q), like(q)); }
  const p = page(c);
  const rows = await all(c,
    `SELECT p.user_id AS id, u.name, p.trade, p.city, p.years, p.verified, p.avatar_key,
            ${RATING} AS rating, ${RCOUNT} AS review_count,
            (SELECT image_key FROM portfolio WHERE user_id = p.user_id ORDER BY created_at DESC LIMIT 1) AS cover,
            (SELECT COUNT(*) FROM portfolio WHERE user_id = p.user_id) AS photo_count
       FROM profiles p JOIN users u ON u.id = p.user_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.verified DESC, review_count DESC, photo_count DESC, p.created_at DESC
      LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE + 1, p * PAGE_SIZE);
  return { items: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
});

route('GET', '/workers/:id', async (c) => {
  const id = c.params[0];
  const w = await first(c,
    `SELECT p.user_id AS id, u.name, p.trade, p.city, p.bio, p.years, p.verified, p.avatar_key,
            ${c.user ? 'p.whatsapp' : 'NULL'} AS whatsapp, ${RATING} AS rating, ${RCOUNT} AS review_count
       FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`, id);
  if (!w) throw new HttpError(404, 'not_found');
  const portfolio = await all(c,
    'SELECT id, image_key, caption FROM portfolio WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', id);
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
  const comment = optStr(b.comment, { max: 500 });
  await run(c,
    `INSERT INTO reviews(id, worker_id, user_id, rating, comment, created_at) VALUES(?,?,?,?,?,?)
     ON CONFLICT(worker_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment`,
    crypto.randomUUID(), id, c.user.id, rating, comment, nowSec());
  return { ok: true };
});

/* ---------- jobs ---------- */

const JOB_COLS = `j.id, j.trade, j.city, j.title, j.budget, j.urgent, j.status, j.image_key, j.created_at,
  (SELECT COUNT(*) FROM offers o WHERE o.job_id = j.id) AS offers_count`;

route('GET', '/jobs', async (c) => {
  const trade = filterParam(c, 'trade', TRADES);
  const city = filterParam(c, 'city', CITIES);
  const where = [`j.status = 'open'`];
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
    title: str(b.title, { min: 4, max: 100 }),
    description: optStr(b.description, { max: 1500 }),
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
  if (!job) throw new HttpError(404, 'not_found');
  const isOwner = c.user?.id === job.owner_id;
  let offers = [];
  let myOffer = null;
  if (isOwner) {
    offers = await all(c,
      `SELECT o.id, o.price, o.message, o.created_at, o.user_id AS worker_id, u.name, p.trade, p.city,
              p.verified, p.avatar_key, p.whatsapp,
              (SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.worker_id = o.user_id) AS rating
         FROM offers o JOIN users u ON u.id = o.user_id JOIN profiles p ON p.user_id = o.user_id
        WHERE o.job_id = ? ORDER BY o.price ASC, o.created_at ASC`, id);
  } else if (c.user) {
    myOffer = await first(c, 'SELECT id, price, message FROM offers WHERE job_id = ? AND user_id = ?', id, c.user.id);
  }
  const hasProfile = c.user ? Boolean(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', c.user.id)) : false;
  delete job.owner_id;
  return { job, isOwner, offers, myOffer, canOffer: Boolean(c.user) && hasProfile && !isOwner, hasProfile };
});

route('POST', '/jobs/:id/offers', async (c) => {
  requireUser(c);
  const id = c.params[0];
  const job = await first(c, 'SELECT user_id, status FROM jobs WHERE id = ?', id);
  if (!job) throw new HttpError(404, 'not_found');
  if (job.user_id === c.user.id) throw new HttpError(403, 'own_job');
  if (job.status !== 'open') throw new HttpError(409, 'job_closed');
  if (!(await first(c, 'SELECT 1 FROM profiles WHERE user_id = ?', c.user.id))) throw new HttpError(403, 'need_profile');
  await rateLimit(c, `offer:${c.user.id}`, 50, 86400);
  const b = await readJson(c.request);
  const price = int(b.price, { min: 1, max: 10_000_000 });
  const message = optStr(b.message, { max: 500 });
  await run(c,
    `INSERT INTO offers(id, job_id, user_id, price, message, created_at) VALUES(?,?,?,?,?,?)
     ON CONFLICT(job_id, user_id) DO UPDATE SET price = excluded.price, message = excluded.message`,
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
    `SELECT ${JOB_COLS} FROM jobs j WHERE j.user_id = ? ORDER BY j.created_at DESC LIMIT 50`, c.user.id) };
});

route('GET', '/my/offers', async (c) => {
  requireUser(c);
  return { items: await all(c,
    `SELECT o.id, o.price, o.created_at, j.id AS job_id, j.title, j.trade, j.city, j.status
       FROM offers o JOIN jobs j ON j.id = o.job_id
      WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 50`, c.user.id) };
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
