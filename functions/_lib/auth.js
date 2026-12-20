import { HttpError, json, nowSec } from './http.js';
import { SESSION_SECONDS } from './constants.js';

const enc = new TextEncoder();
const COOKIE = 'mid';

const toB64 = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(text) {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Workers allow at most 100,000 PBKDF2 iterations.
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: toB64(await derive(password, salt)), salt: toB64(salt) };
}

const DUMMY_SALT = new Uint8Array(16); // fixed value, only used to equalize timing

export async function checkPassword(password, hash, salt) {
  if (!hash || !salt) {
    await derive(password, DUMMY_SALT); // keep timing similar when the account does not exist
    return false;
  }
  return safeEqual(toB64(await derive(password, fromB64(salt))), hash);
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function cookieString(c, value, maxAge) {
  const secure = new URL(c.request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function loadUser(c) {
  c.user = null;
  const token = readCookie(c.request, COOKIE);
  if (!token || token.length < 20 || token.length > 100) return;
  c.token = token;
  c.user = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.phone
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(token), nowSec()).first();
}

export function requireUser(c) {
  if (!c.user) throw new HttpError(401, 'unauthorized');
  return c.user;
}

export async function startSession(c, userId, body = { ok: true }) {
  // A suspended account cannot sign in, whatever the method.
  if (await c.env.DB.prepare('SELECT 1 FROM suspensions WHERE user_id = ?').bind(userId).first()) {
    throw new HttpError(403, 'suspended');
  }
  const token = toB64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await c.env.DB.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)')
    .bind(await sha256(token), userId, nowSec() + SESSION_SECONDS).run();
  // Clean up expired sessions now and then.
  if (Math.random() < 0.05) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowSec()).run();
  }
  return json(body, 200, { 'set-cookie': cookieString(c, token, SESSION_SECONDS) });
}

export async function endSession(c) {
  if (c.token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(c.token)).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': cookieString(c, '', 0) });
}

export async function rateLimit(c, key, max, windowSec) {
  const now = nowSec();
  const row = await c.env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || row.reset_at <= now) {
    await c.env.DB.prepare(
      `INSERT INTO rate_limits(key, count, reset_at) VALUES(?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
    ).bind(key, now + windowSec).run();
    return;
  }
  if (row.count >= max) throw new HttpError(429, 'rate_limited');
  await c.env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
}
