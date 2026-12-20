export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const bad = () => new HttpError(400, 'invalid_input');

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export async function readJson(request, maxChars = 20000) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new HttpError(415, 'invalid_input');
  const text = await request.text();
  if (text.length > maxChars) throw new HttpError(413, 'invalid_input');
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw bad();
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad();
  return value;
}

// Removes control characters except newline and tab.
const clean = (s) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '');

export function str(v, { min = 0, max = 200, trim = true } = {}) {
  if (typeof v !== 'string') throw bad();
  let s = clean(v);
  if (trim) s = s.trim();
  if (s.length < min || s.length > max) throw bad();
  return s;
}

export function optStr(v, opts = {}) {
  if (v === undefined || v === null || v === '') return '';
  return str(v, { ...opts, min: 0 });
}

export function int(v, { min = 0, max = 1_000_000 } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw bad();
  return n;
}

export function optInt(v, opts = {}) {
  if (v === undefined || v === null || v === '') return null;
  return int(v, opts);
}

export function oneOf(v, list) {
  if (typeof v !== 'string' || !list.includes(v)) throw bad();
  return v;
}

export function normEmail(v) {
  const s = str(v, { min: 5, max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw bad();
  return s;
}

// Returns E.164 (+2126...) or throws. Moroccan local numbers (06 / 07 / 05) are accepted.
export function normPhone(v) {
  let s = str(v, { min: 8, max: 25 }).replace(/[\s().-]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^0[5-7]\d{8}$/.test(s)) s = '+212' + s.slice(1);
  if (!/^\+\d{8,15}$/.test(s)) throw bad();
  return s;
}

export const nowSec = () => Math.floor(Date.now() / 1000);
