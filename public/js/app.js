import { dict, LANGS, TRADE_WORDS } from './i18n.js';
import { tradeIcon } from './icons.js';

/* ---------- state and helpers ---------- */

const root = document.getElementById('app');

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
const session = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

function initialLang() {
  const saved = store.get('lang');
  if (saved && dict[saved]) return saved;
  const nav = (navigator.language || 'fr').slice(0, 2).toLowerCase();
  return dict[nav] ? nav : 'fr';
}

const S = {
  lang: initialLang(),
  config: null,
  me: { user: null },
  filters: { trade: '', city: store.get('city') || '', q: '' },
  jobFilters: { trade: '', city: store.get('city') || '' },
  tradesOpen: false,
  nav: 0,
  title: '',
  rendered: false,
  keep: null,
};

const locale = () => (S.lang === 'ar' ? 'ar-MA-u-nu-latn' : S.lang);
const t = (key, vars) => {
  let s = dict[S.lang][key] ?? dict.fr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
};
// Plural-aware text: the dictionary value is { zero, one, two, few, many, other }.
const tp = (key, n, vars = {}) => {
  const forms = dict[S.lang][key] ?? dict.fr[key];
  const pick = (n === 0 && forms.zero) ? 'zero' : new Intl.PluralRules(locale()).select(n);
  const s = forms[pick] ?? forms.other;
  return Object.entries({ n: fmt(n), ...vars }).reduce((acc, [k, v]) => acc.replace(`{${k}}`, v), s);
};
const tr = (kind, key) => dict[S.lang][kind]?.[key] ?? key;
const trIn = (lang, kind, key) => dict[lang][kind]?.[key] ?? key;
const fmt = (n) => new Intl.NumberFormat(locale()).format(n);
const money = (n) => `${fmt(n)} ${t('dh')}`;
const fmtDate = (sec) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(sec * 1000));
const otherLang = () => (S.lang === 'ar' ? 'fr' : 'ar');

function ago(sec) {
  const diff = Math.round(sec - Date.now() / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return t('just_now');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return rtf.format(Math.round(diff / (86400 * 30)), 'month');
}

class ApiError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'maalem',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('network', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) throw new ApiError(data?.error || 'server', res.status);
  return data;
}

const errMsg = (e) => t('err_' + (e?.code || 'server'));

/* ---------- tiny DOM builder (user text is always inserted as text, never as HTML) ---------- */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
}

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  jobs: '<rect x="3" y="7" width="18" height="13" rx="1.5"/><path d="M8.5 7V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2M3 12.5h18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  pin: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  wa: '<path d="M4 20l1.3-3.9A8.3 8.3 0 1 1 8.2 19z"/><path d="M9.2 8.6c-.3 2.8 2.9 6.2 6 6l.9-1.5-2-1.1-1 .8a4 4 0 0 1-2-2l.8-1-1-2z"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  megaphone: '<path d="M3 10v4a1 1 0 0 0 1 1h3l8 4V5L7 9H4a1 1 0 0 0-1 1z"/><path d="M18.5 9a4 4 0 0 1 0 6"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  minus: '<path d="M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  spark: '<path d="M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4z"/>',
  bank: '<path d="M3 10h18L12 4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v.01M17.5 14.5v.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  photo: '<rect x="3" y="5" width="18" height="15" rx="1.5"/><circle cx="9" cy="10.5" r="2"/><path d="m21 17-5-5-9 8"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18v2M18 14h2"/>',
  print: '<path d="M7 9V4h10v5"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v6H7z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  fb: '<path d="M14.5 8.5H17V5h-2.5C12 5 10.5 6.6 10.5 9v2H8v3.5h2.5V21H14v-6.5h2.6l.4-3.5h-3V9.2c0-.4.3-.7.5-.7z"/>',
};
const STAR = '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8L3.5 9.7l5.9-.9z"/>';
function svgEl(markup, viewBox = '0 0 24 24') {
  const span = document.createElement('span');
  span.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${markup}</svg>`;
  return span.firstChild;
}
function icon(name) {
  const el = svgEl(ICONS[name]);
  el.setAttribute('fill', 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', '2');
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  return el;
}
function star(filled) {
  const el = svgEl(STAR);
  el.setAttribute('fill', filled ? 'currentColor' : 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', '1.8');
  el.setAttribute('stroke-linejoin', 'round');
  return el;
}
// The mark: a saffron dot, a lamp lit in the workshop.
function brandMark() {
  const el = svgEl('<circle cx="6" cy="6" r="6" fill="currentColor"/>', '0 0 12 12');
  el.setAttribute('class', 'brand-mark');
  return el;
}

/* ---------- theme (dark by default, light on request; theme.js sets it before first paint) ---------- */

const THEME_COLOR = { dark: '#111214', light: '#ffffff' };
const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function setTheme(next) {
  document.documentElement.dataset.theme = next;
  store.set('theme', next);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[next]);
  document.querySelectorAll('.theme-btn').forEach(paintThemeBtn);
}
function paintThemeBtn(btn) {
  const dark = theme() === 'dark';
  btn.replaceChildren(icon(dark ? 'sun' : 'moon'));
  btn.setAttribute('aria-label', t(dark ? 'theme_to_light' : 'theme_to_dark'));
  btn.title = btn.getAttribute('aria-label');
}
function themeBtn() {
  const btn = h('button', { class: 'icon-btn theme-btn', type: 'button', onclick: () => setTheme(theme() === 'dark' ? 'light' : 'dark') });
  paintThemeBtn(btn);
  return btn;
}

let toastTimer;
function toast(msg) {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const el = h('div', { class: 'toast', role: 'status' }, icon('check'), h('span', {}, msg));
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

// Shows a spinner and "Sending…" in a button while `fn` runs.
async function busy(btn, fn) {
  const kids = [...btn.childNodes];
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', {}, t('busy')));
  try { return await fn(); } finally {
    if (btn.isConnected) {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.replaceChildren(...kids);
    }
  }
}

/* ---------- forms: labels, inline errors, validation ---------- */

let uid = 0;
function field(label, control, { hint, name } = {}) {
  const id = control.id || ('f' + (++uid));
  control.id = id;
  if (name && !control.name) control.name = name;
  const hintEl = hint ? h('span', { class: 'hint', id: id + '-h' }, hint) : null;
  if (hintEl) control.setAttribute('aria-describedby', id + '-h');
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hintEl);
}

function setErr(control, msg) {
  const box = control.closest('.field');
  if (!box) return;
  box.querySelector('.field-err')?.remove();
  box.classList.toggle('bad', Boolean(msg));
  if (msg) {
    const id = control.id + '-e';
    box.append(h('span', { class: 'field-err', id }, icon('alert'), h('span', {}, msg)));
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', [control.id + '-h', id].filter((x) => document.getElementById(x) || x === id).join(' '));
  } else {
    control.removeAttribute('aria-invalid');
  }
}

function formErr(form, msg) {
  form.querySelector(':scope > .form-err')?.remove();
  if (!msg) return;
  const box = h('div', { class: 'form-err', role: 'alert' }, msg);
  form.prepend(box);
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

const PHONE_RE = /^(\+|00)?\d{8,15}$/;
const MA_LOCAL_RE = /^0[5-7]\d{8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const cleanPhone = (v) => v.replace(/[\s().-]/g, '');
const isPhone = (v) => { const s = cleanPhone(v); return MA_LOCAL_RE.test(s) || PHONE_RE.test(s); };

// rules: [[control, check(value) -> error key or null], ...]. Returns true when all pass.
function validate(form, rules) {
  formErr(form, null);
  let firstBad = null;
  for (const [control, check] of rules) {
    const v = control.type === 'checkbox' ? control.checked : control.value.trim();
    const key = check(v);
    setErr(control, key ? t(key) : null);
    if (key && !firstBad) firstBad = control;
  }
  if (firstBad) { firstBad.focus(); return false; }
  return true;
}
const need = (v) => (v ? null : 'err_required');
const needChoice = (v) => (v ? null : 'err_choose');
const needPhone = (v) => (!v ? 'err_required' : isPhone(v) ? null : 'err_phone_format');
const needId = (v) => (!v ? 'err_required' : (v.includes('@') ? (EMAIL_RE.test(v) ? null : 'err_email_format') : (isPhone(v) ? null : 'err_id_format')));
const minLen = (n, key) => (v) => (!v ? 'err_required' : v.length < n ? key : null);
const optNumber = (v) => (!v || /^\d+$/.test(v) ? null : 'err_number');
const needNumber = (v) => (!v ? 'err_required' : /^\d+$/.test(v) ? null : 'err_number');

// Same rule as the server (functions/_lib/contact.js): no phone numbers, e-mails or links in free text.
const CONTACT_NUM = /(?:\+|00)?\d(?:[\s.\-()/_]{0,3}\d){7,}/g;
const CONTACT_LINK = /(?:https?:\/\/|www\.|wa\.me|t\.me|\b[\w-]+\.(?:com|ma|net|org|me|io|fr|co|app|link)\b)|[\w.+-]+@[\w-]+\.[a-z]{2,}|(?:^|\s)@[\w.]{3,}/i;
function hasContact(text) {
  const s = String(text || '').replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660).replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06F0);
  for (const m of s.match(CONTACT_NUM) || []) {
    const d = m.replace(/\D/g, '');
    if (d.length >= 10 || (d.length === 9 && /^[5-7]/.test(d))) return true;
  }
  return CONTACT_LINK.test(s);
}
const noContact = (v) => (hasContact(v) ? 'err_no_contact' : null);
const allOf = (...checks) => (v) => checks.reduce((err, check) => err || check(v), null);

// Shows a server error next to the field it concerns when we know which one, else at the top of the form.
function showApiErr(form, e, fieldFor = {}) {
  const control = fieldFor[e?.code];
  if (control) { setErr(control, errMsg(e)); control.focus(); } else formErr(form, errMsg(e));
}

/* ---------- dialogs ---------- */

function openSheet(title, build, cls = '') {
  const prev = document.activeElement;
  const dlg = h('dialog', { class: 'sheet ' + cls, 'aria-labelledby': 'sheet-title' });
  const close = () => dlg.close();
  dlg.addEventListener('close', () => { dlg.remove(); if (prev?.isConnected) prev.focus(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.append(h('div', { class: 'sheet-in' },
    h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title' }, title),
      h('button', { class: 'x', type: 'button', 'aria-label': t('close'), onclick: close }, icon('x'))),
    build(close)));
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

function confirmSheet(title, body, okLabel) {
  return new Promise((resolve) => {
    let ok = false;
    const dlg = openSheet(title, (close) => h('div', { class: 'stack' }, h('p', {}, body),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => { ok = true; close(); } }, okLabel),
        h('button', { class: 'btn ghost', type: 'button', onclick: close }, t('cancel')))));
    dlg.addEventListener('close', () => resolve(ok));
  });
}

function verifiedSheet() {
  openSheet(t('verified_title'), () => h('div', { class: 'stack verified-sheet' },
    h('div', { class: 'badge' }, h('span', { class: 'tag verified' }, icon('shield'), t('verified'))),
    h('p', {}, t('verified_body')),
    h('p', { class: 'hint' }, t('verified_note')),
    h('a', { class: 'btn text', href: '#/about' }, t('footer_help'))));
}

function openLightbox(item) {
  const prev = document.activeElement;
  const dlg = h('dialog', { class: 'lightbox', 'aria-label': item.caption || t('portfolio') });
  dlg.addEventListener('close', () => { dlg.remove(); if (prev?.isConnected) prev.focus(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.classList.contains('lightbox-in')) dlg.close(); });
  dlg.append(h('button', { class: 'x', type: 'button', 'aria-label': t('close'), onclick: () => dlg.close() }, icon('x')),
    h('div', { class: 'lightbox-in' }, h('figure', { style: 'margin:0' },
      h('img', { src: imgUrl(item.image_key), alt: item.caption || '' }),
      item.caption ? h('p', { dir: 'auto' }, item.caption) : null)));
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- images ---------- */

const imgUrl = (key) => `/api/img/${key}`;

function pickImage() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.click();
  });
}

async function toJpeg(file, max, quality) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  const w0 = bitmap.width || bitmap.naturalWidth;
  const h0 = bitmap.height || bitmap.naturalHeight;
  const scale = Math.min(1, max / Math.max(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w0 * scale);
  canvas.height = Math.round(h0 * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

async function uploadPhoto(file, max = 1280) {
  // Try progressively smaller versions until the photo is light enough (the server accepts up to 900 KB).
  let blob = null;
  try {
    for (const [size, quality] of [[max, 0.82], [1000, 0.7], [800, 0.6], [600, 0.55]]) {
      blob = await toJpeg(file, Math.min(size, max), quality);
      if (blob && blob.size <= 800_000) break;
    }
  } catch { throw new ApiError('upload_failed', 0); }
  if (!blob || blob.size > 880_000) throw new ApiError('upload_failed', 0);
  let res;
  try {
    res = await fetch('/api/upload', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'maalem', 'Content-Type': 'image/jpeg' },
      body: blob,
    });
  } catch {
    throw new ApiError('network', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || 'upload_failed', res.status);
  return data.key;
}

// A photo picker that shows progress while the photo is compressed and uploaded.
function photoPicker({ label, changeLabel, max, onDone, current, render }) {
  const box = h('div', { class: 'photo-pick' });
  const status = h('span', { class: 'status', role: 'status' });
  const btn = h('button', { class: 'btn ghost small', type: 'button' }, icon('photo'), current ? changeLabel : label);
  btn.addEventListener('click', async () => {
    const file = await pickImage();
    if (!file) return;
    btn.disabled = true;
    status.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), t('uploading'));
    try {
      const key = await uploadPhoto(file, max);
      status.replaceChildren();
      await onDone(key);
      draw(key);
    } catch (e) {
      status.replaceChildren(h('span', { class: 'field-err' }, icon('alert'), errMsg(e)));
    }
    btn.disabled = false;
  });
  function draw(key) {
    btn.lastChild.textContent = key ? changeLabel : label;
    box.replaceChildren(...[render ? render(key) : (key ? h('img', { src: imgUrl(key), alt: '' }) : null), btn, status].filter(Boolean));
  }
  draw(current);
  return box;
}

/* ---------- search: problem words to a trade ---------- */

const norm = (s) => String(s).toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\s+/g, ' ').trim();

function findTrade(q) {
  const text = ' ' + norm(q) + ' ';
  if (text.trim().length < 2) return null;
  let best = null;
  let bestLen = 0;
  for (const key of S.config.trades) {
    const words = [...(TRADE_WORDS[key] || []), ...LANGS.map((l) => trIn(l.code, 'trades', key))];
    for (const w of words) {
      const nw = norm(w);
      if (nw.length >= 2 && text.includes(nw) && nw.length > bestLen) { best = key; bestLen = nw.length; }
    }
  }
  return best;
}

/* ---------- shared pieces ---------- */

function langSwitch() {
  return h('div', { class: 'langs', role: 'group', 'aria-label': t('lang_label') },
    LANGS.map((l) => h('button', {
      type: 'button', lang: l.code, 'aria-pressed': String(S.lang === l.code), title: l.name,
      onclick: () => setLang(l.code),
    }, l.short)));
}

function select(options, value, onchange, attrs = {}, placeholder) {
  const el = h('select', { ...attrs, onchange: (e) => { el.classList.toggle('unset', !e.target.value); onchange(e.target.value); } },
    placeholder ? h('option', { value: '' }, placeholder) : null,
    options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value || '';
  el.classList.toggle('unset', !el.value);
  return el;
}

const tradeOptions = (withAll) => [
  ...(withAll ? [['', t('all_trades')]] : []),
  ...S.config.trades.map((k) => [k, tr('trades', k)]),
];
const cityOptions = (withAll) => [
  ...(withAll ? [['', t('all_morocco')]] : []),
  ...S.config.cities.map((k) => [k, tr('cities', k)]),
];

function avatar(name, key, big = false) {
  const initial = (name || '?').trim().slice(0, 1).toUpperCase();
  return h('span', { class: 'avatar' + (big ? ' lg' : ''), 'aria-hidden': 'true' },
    key ? h('img', { src: imgUrl(key), alt: '', loading: 'lazy' }) : initial);
}

function ratingBits(rating, count) {
  if (!count) return h('span', { class: 'rate' }, h('small', {}, t('no_reviews')));
  return h('span', { class: 'rate', 'aria-label': `${t('rating_of', { r: fmt(rating) })} · ${tp('reviews_n', count)}` },
    star(true), h('span', { 'aria-hidden': 'true' }, fmt(rating)), h('small', { 'aria-hidden': 'true' }, `(${fmt(count)})`));
}

function siteBar(nav) {
  return h('header', { class: 'site-bar' },
    h('div', { class: 'site-bar-in' },
      h('a', { class: 'brand', href: '#/', 'aria-label': `${t('brand')} · ${t('nav_home')}` },
        brandMark(),
        h('span', { class: 'brand-words', 'aria-hidden': 'true' },
          h('span', {}, t('brand')), h('span', { class: 'other', lang: otherLang() === 'ar' ? 'ar' : 'fr' }, t('brand_other')))),
      h('div', { class: 'site-tools' },
        langSwitch(),
        themeBtn(),
        h('a', { class: 'acct-btn', href: '#/me', 'aria-label': t('nav_me'), 'aria-current': nav === 'me' ? 'page' : null }, icon('user')))));
}

function mainNav(nav) {
  const item = (id, href, label, ic, cls = '', badge = 0) =>
    h('a', { href, class: cls || null, 'aria-current': nav === id ? 'page' : null },
      icon(ic), h('span', {}, label),
      badge ? h('b', { class: 'nav-badge', 'aria-label': tp('new_offers_n', badge) }, badge > 9 ? '9+' : fmt(badge)) : null);
  return h('nav', { class: 'nav', 'aria-label': t('nav_main') },
    h('div', { class: 'nav-in' },
      item('home', '#/', t('nav_home'), 'home'),
      item('jobs', '#/jobs', t('nav_jobs'), 'jobs'),
      item('post', '#/post', t('nav_post'), 'plus', 'post'),
      item('me', '#/me', t('nav_me'), 'user', '', S.me?.newOffers || 0)));
}

function footer() {
  const support = S.config?.support;
  return h('footer', { class: 'foot' },
    h('div', { class: 'brandline' }, brandMark(), h('span', {}, 'Maalem'), h('span', { lang: 'ar' }, 'معلّم')),
    h('nav', { 'aria-label': t('footer_help') },
      h('a', { href: '#/about' }, t('footer_help')),
      h('a', { href: '#/privacy' }, t('footer_privacy')),
      h('a', { href: '#/terms' }, t('footer_terms')),
      support ? h('a', { href: waLink(support), target: '_blank', rel: 'noopener noreferrer' }, t('footer_support')) : null),
    h('p', { class: 'free' }, t('free_clients')),
    S.config?.trades ? h('nav', { class: 'foot-trades', 'aria-label': t('footer_trades') },
      h('h2', {}, S.filters.city && S.filters.city !== 'other' ? t('footer_trades_in', { c: tr('cities', S.filters.city) }) : t('footer_trades')),
      h('ul', {}, S.config.trades.filter((k) => k !== 'other').map((k) => h('li', {}, h('a', { href: tradeHref(k, S.filters.city) }, tr('trades', k)))))) : null);
}

function page({ nav, head, body, foot = true }) {
  return h('div', { class: 'app' },
    siteBar(nav),
    mainNav(nav),
    h('div', { class: 'wrap' },
      h('main', { id: 'main' }, head, body),
      foot ? footer() : null));
}

function pageHead(title, backHref) {
  return h('div', { class: 'page-top' },
    backHref !== null ? h('button', { class: 'back', type: 'button', 'aria-label': t('back'), onclick: () => {
      if (backHref) location.hash = backHref; else if (history.length > 1) history.back(); else location.hash = '/';
    } }, icon('back')) : null,
    h('h1', { tabindex: '-1' }, title));
}

const loader = () => h('div', { class: 'loader', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), t('loading'));

function errorBox(e, retry) {
  return h('div', { class: 'empty', role: 'alert' }, h('p', {}, errMsg(e)),
    retry ? h('button', { class: 'btn ghost small', type: 'button', onclick: retry }, t('retry')) : null);
}

function goneView(nav, msg, href, label) {
  S.title = t('notfound_title');
  return page({ nav, head: pageHead(t('notfound_title'), null), body: h('div', { class: 'empty' },
    h('strong', {}, msg), h('a', { class: 'btn primary', href }, label)) });
}

// Sends a signed-out visitor to sign in, remembering where to come back and why.
function requireSignin(next, why) {
  if (S.me.user) return false;
  session.set('next', next);
  if (why) session.set('why', why); else session.del('why');
  location.hash = '/signin';
  return true;
}

function waLink(number) {
  const digits = String(number).replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(t('wa_hello'))}`;
}

/* ---------- list cards ---------- */

function workerCard(w) {
  return h('a', { class: 'wcard', href: `#/w/${w.id}` },
    h('div', { class: 'plate' },
      tradeIcon(w.trade), h('span', {}, tr('trades', w.trade)), h('span', { class: 'city-name' }, tr('cities', w.city))),
    w.cover ? h('div', { class: 'cover' }, h('img', { src: imgUrl(w.cover), alt: '', loading: 'lazy' })) : null,
    h('div', { class: 'wmeta' },
      avatar(w.name, w.avatar_key),
      h('div', { class: 'who' },
        h('strong', { dir: 'auto' }, w.name),
        h('span', { class: 'facts-line' },
          w.pro ? h('span', { class: 'tag pro' }, t('plan_pro')) : null,
          w.verified ? h('span', { class: 'with-icon' }, icon('shield'), t('verified')) : null,
          w.years ? h('span', {}, tp('years', w.years)) : null)),
      ratingBits(w.rating, w.review_count)));
}

function jobCard(j, showStatus = false) {
  return h('a', { class: 'jcard', href: `#/j/${j.id}` },
    h('div', { class: 'row' },
      j.urgent ? h('span', { class: 'tag urgent' }, t('urgent')) : null,
      j.new_offers ? h('span', { class: 'tag new' }, tp('new_offers_n', j.new_offers)) : null,
      showStatus ? h('span', { class: 'tag ' + (j.status === 'open' ? 'open' : 'closed') }, t(j.status === 'open' ? 'job_open' : j.status === 'removed' ? 'job_removed' : 'job_closed')) : null,
      h('span', {}, ago(j.created_at))),
    h('h3', { dir: 'auto' }, j.title),
    h('div', { class: 'row' },
      h('span', { class: 'with-icon' }, tradeIcon(j.trade), tr('trades', j.trade)),
      h('span', { class: 'with-icon' }, icon('pin'), tr('cities', j.city)),
      j.budget ? h('span', {}, t('budget'), ': ', h('b', { class: 'num' }, money(j.budget))) : null,
      h('span', {}, tp('offers_n', j.offers_count))),
    j.image_key ? h('img', { class: 'thumb', src: imgUrl(j.image_key), alt: '', loading: 'lazy' }) : null);
}

// A paged list with a "show more" button. `fetchPage(n)` returns { items, hasMore }.
function pagedList(fetchPage, renderItem, emptyNode, cls = 'list') {
  const list = h('div', { class: cls });
  const more = h('button', { class: 'btn ghost', type: 'button' }, t('load_more'));
  const wrap = h('div', { 'aria-live': 'polite' }, loader());
  let pageNo = 0;
  async function load() {
    try {
      const { items, hasMore } = await (pageNo ? busy(more, () => fetchPage(pageNo)) : fetchPage(pageNo));
      if (pageNo === 0 && !items.length) { wrap.replaceChildren(emptyNode()); return; }
      if (pageNo === 0) wrap.replaceChildren(list);
      append(list, items.map(renderItem));
      pageNo += 1;
      wrap.querySelector('.more-wrap')?.remove();
      if (hasMore) wrap.append(h('div', { class: 'more-wrap' }, more));
    } catch (e) {
      wrap.replaceChildren(errorBox(e, () => { wrap.replaceChildren(loader()); load(); }));
    }
  }
  more.addEventListener('click', load);
  load();
  return wrap;
}

/* ---------- views ---------- */

async function homeView() {
  const f = S.filters;
  S.title = '';

  const note = h('p', { class: 'search-note', role: 'status' });
  const q = h('input', { type: 'search', name: 'q', id: 'q', placeholder: t('search_ph'), autocomplete: 'off', enterkeyhint: 'search', value: f.q });
  const search = h('form', { class: 'search', role: 'search', onsubmit: (e) => {
    e.preventDefault();
    const text = q.value.trim();
    if (!text) { f.q = ''; f.trade = ''; refresh(); return; }
    const trade = findTrade(text);
    if (trade) { f.trade = trade; f.q = ''; } else { f.trade = ''; f.q = text; }
    S.lastSearch = text;
    refresh(true);
  } },
  h('label', { class: 'sr', for: 'q' }, t('search_label')), q,
  h('button', { type: 'submit', 'aria-label': t('search_go') }, icon('search')));

  const city = h('label', { class: 'city' }, h('span', { class: 'sr' }, t('f_city')), icon('pin'),
    select(cityOptions(true), f.city, (v) => { f.city = v; store.set('city', v); S.jobFilters.city = v; refresh(true); }, { name: 'city' }));
  city.querySelector('svg').classList.add('pin');

  const signs = h('div', { class: 'signs', role: 'group', 'aria-label': t('f_trade') });
  function drawSigns() {
    const open = S.tradesOpen || (f.trade && S.config.trades.indexOf(f.trade) >= 8);
    const trades = open ? S.config.trades : S.config.trades.slice(0, 8);
    const second = otherLang();
    signs.replaceChildren(...trades.map((k) => h('button', {
      class: 'sign', type: 'button', 'aria-pressed': String(f.trade === k),
      onclick: () => {
        f.trade = f.trade === k ? '' : k;
        f.q = '';
        q.value = '';
        S.lastSearch = '';
        refresh(true);
        const el = signs.querySelector(`[data-k="${k}"]`);
        if (el) { el.classList.add('swing'); el.focus({ preventScroll: true }); }
      },
      'data-k': k,
    }, tradeIcon(k), h('span', { class: 'lb' }, tr('trades', k)),
    h('span', { class: 'lb2', lang: second, 'aria-hidden': 'true' }, trIn(second, 'trades', k)))),
    h('button', { class: 'sign more', type: 'button', 'aria-expanded': String(open), onclick: () => {
      S.tradesOpen = !open; drawSigns(); signs.querySelector('.more')?.focus();
    } }, h('span', { class: 'em' }, icon(open ? 'minus' : 'grid')), h('span', { class: 'lb' }, open ? t('show_less') : t('show_more'))));
  }
  drawSigns();

  const listHead = h('div', { class: 'section-head', id: 'list' }, h('h2', {}, t('workers')), h('span', { class: 'sub' }));
  const listSlot = h('div', {});

  function emptyWorkers() {
    const filtered = f.trade || f.city || f.q;
    const params = new URLSearchParams({ ...(f.trade ? { trade: f.trade } : {}), ...(f.city ? { city: f.city } : {}) });
    return h('div', { class: 'empty' },
      h('strong', {}, filtered ? t('empty_workers') : t('empty_workers_all')),
      h('p', {}, t('empty_workers_sub')),
      h('a', { class: 'btn primary', href: '#/post' + (params.toString() ? '?' + params : '') }, icon('megaphone'), t('post_request')),
      S.me.profile ? null : h('p', { class: 'alt' }, t('maalem_q'), ' ', h('a', { href: '#/join/worker' }, t('maalem_link'))));
  }

  function refresh(scroll = false) {
    const parts = [f.trade ? tr('trades', f.trade) : (f.q ? `« ${f.q} »` : t('all_trades')), f.city ? tr('cities', f.city) : t('all_morocco')];
    listHead.querySelector('.sub').textContent = parts.join(' · ');
    if (S.lastSearch) {
      note.replaceChildren(f.trade ? t('search_found', { trade: tr('trades', f.trade) }) : t('search_none', { q: S.lastSearch }),
        h('button', { class: 'btn text', type: 'button', onclick: () => { S.lastSearch = ''; q.value = ''; f.q = ''; f.trade = ''; drawSigns(); refresh(); } }, t('clear')));
    } else note.replaceChildren();
    drawSigns();
    const params = new URLSearchParams({ ...(f.trade ? { trade: f.trade } : {}), ...(f.city ? { city: f.city } : {}), ...(f.q ? { q: f.q } : {}) });
    listSlot.replaceChildren(pagedList(
      (n) => api('GET', `/workers?${params}&page=${n}`), workerCard, emptyWorkers, 'list two'));
    if (scroll) listHead.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  const how = h('section', { class: 'how', 'aria-labelledby': 'how-t' },
    h('h2', { id: 'how-t' }, t('how_title')),
    h('ol', {},
      h('li', {}, h('span', { class: 'plate p1' }, icon('search')), h('div', {}, h('strong', {}, t('how_1_t')), h('span', {}, t('how_1_s')))),
      h('li', {}, h('span', { class: 'plate p2' }, icon('wa')), h('div', {}, h('strong', {}, t('how_2_t')), h('span', {}, t('how_2_s')))),
      h('li', {}, h('span', { class: 'plate p3' }, icon('megaphone')), h('div', {}, h('strong', {}, t('how_3_t')), h('span', {}, t('how_3_s'))))),
    h('p', { class: 'free' }, t('free_clients')),
    h('a', { class: 'btn text', href: '#/about', style: 'padding-inline:0' }, t('footer_help')));

  const maalemLine = S.me.profile ? null : h('p', { class: 'maalem-line' },
    h('strong', {}, t('maalem_q')), h('a', { href: '#/join/worker' }, t('maalem_link')));

  const head = h('div', { class: 'hero' }, h('h1', { tabindex: '-1' }, t('hero_a'), ' ', h('em', {}, h('span', {}, t('hero_b')))), h('p', {}, t('hero_sub')));
  const body = [
    h('div', { class: 'home-grid' },
      h('div', {}, h('div', { class: 'finder' }, search, note, city), signs, maalemLine),
      how),
    listHead, listSlot,
  ];
  refresh(false);
  return page({ nav: 'home', head, body });
}

async function jobsView() {
  const f = S.jobFilters;
  S.title = t('jobs');
  const slot = h('div', {});
  const draw = () => {
    const params = new URLSearchParams({ ...(f.trade ? { trade: f.trade } : {}), ...(f.city ? { city: f.city } : {}) });
    slot.replaceChildren(pagedList(
      (n) => api('GET', `/jobs?${params}&page=${n}`),
      (j) => jobCard(j),
      () => h('div', { class: 'empty' }, h('strong', {}, t('empty_jobs')), h('p', {}, t('empty_jobs_sub')),
        h('div', { class: 'actions', style: 'margin:0' },
          S.me.profile ? null : h('a', { class: 'btn primary', href: S.me.user ? '#/profile' : '#/join/worker' }, t('create_profile')),
          h('a', { class: 'btn ghost', href: '#/post' }, t('post_request')))),
      'list two'));
  };
  const filters = h('div', { class: 'filters', style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px' },
    field(t('f_trade'), select(tradeOptions(true), f.trade, (v) => { f.trade = v; draw(); }, { name: 'trade' })),
    field(t('f_city'), select(cityOptions(true), f.city, (v) => { f.city = v; store.set('city', v); S.filters.city = v; draw(); }, { name: 'city' })));
  draw();
  return page({ nav: 'jobs', head: pageHead(t('jobs'), null), body: [h('p', { class: 'lead' }, t('jobs_sub')), filters, slot] });
}

function reportSheet(type, id) {
  if (requireSignin(location.hash.slice(1), 'report')) return;
  openSheet(t('report_title'), (close) => {
    const reasons = [['scam', t('report_r_scam')], ['fake', t('report_r_fake')], ['rude', t('report_r_rude')], ['other', t('report_r_other')]];
    const list = h('fieldset', { class: 'radio-list' }, h('legend', {}, t('report_reason')),
      reasons.map(([k, label], i) => h('label', {}, h('input', { type: 'radio', name: 'reason', value: k, checked: i === 0 }), h('span', {}, label))));
    const more = h('textarea', { maxlength: '250', name: 'more' });
    const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('report_send'));
    const form = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const picked = form.querySelector('input[name=reason]:checked');
      const label = reasons.find(([k]) => k === picked.value)[1];
      const reason = `[${picked.value}] ${label}${more.value.trim() ? ' — ' + more.value.trim() : ''}`.slice(0, 300);
      try { await busy(btn, () => api('POST', '/report', { type, id, reason })); close(); toast(t('report_sent')); } catch (err) { formErr(form, errMsg(err)); }
    } }, list, field(t('report_comment'), more), btn);
    return form;
  });
}

async function workerView(id) {
  let data;
  try { data = await api('GET', `/workers/${id}`); } catch (e) {
    if (e.code === 'not_found') return goneView('home', t('worker_gone'), '#/', t('see_workers'));
    return page({ nav: 'home', head: pageHead(t('workers'), '/'), body: errorBox(e, go) });
  }
  const { worker: w, portfolio, reviews, mine, isSelf } = data;
  S.title = `${w.name} · ${tr('trades', w.trade)}`;

  const contact = isSelf
    ? h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '#/share' }, icon('share'), t('share_title')), h('a', { class: 'btn ghost', href: '#/profile' }, t('edit_profile')))
    : S.me.user
      ? h('a', { class: 'btn wa block', href: waLink(w.whatsapp), target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('contact_wa'))
      : [h('button', { class: 'btn primary block', type: 'button', onclick: () => requireSignin(`/w/${id}`, 'contact') }, icon('wa'), t('signin_to_contact')),
        h('p', { class: 'why' }, t('contact_why'))];

  const header = h('div', {},
    h('div', { class: 'pro-head' }, avatar(w.name, w.avatar_key, true),
      h('div', {},
        h('div', { class: 'tag trade' }, tradeIcon(w.trade), tr('trades', w.trade)),
        h('p', { class: 'where with-icon', style: 'margin-top:8px' }, icon('pin'), tr('cities', w.city)))),
    h('div', { class: 'facts' },
      w.pro ? h('span', { class: 'tag pro' }, t('plan_pro')) : null,
      w.verified ? h('button', { class: 'tag verified', type: 'button', onclick: verifiedSheet, 'aria-haspopup': 'dialog' }, icon('shield'), t('verified')) : null,
      ratingBits(w.rating, w.review_count),
      w.years ? h('span', {}, tp('years', w.years)) : null),
    w.bio ? h('p', { class: 'bio', dir: 'auto' }, w.bio) : null,
    h('div', { class: 'contact-box' }, contact));

  const gallery = h('section', {},
    h('div', { class: 'section-head' }, h('h2', {}, t('portfolio'))),
    portfolio.length
      ? h('div', { class: 'grid3' }, portfolio.map((p) => h('button', { type: 'button', 'aria-label': p.caption || t('portfolio'), onclick: () => openLightbox(p) },
        h('img', { src: imgUrl(p.image_key), alt: '', loading: 'lazy' }))))
      : h('div', { class: 'empty plain' }, h('p', {}, t('no_photos'))));

  const reviewList = h('section', {},
    h('div', { class: 'section-head' }, h('h2', {}, t('reviews')), w.review_count ? h('span', { class: 'sub' }, tp('reviews_n', w.review_count)) : null),
    h('div', { class: 'list' }, reviews.length
      ? reviews.map((r) => h('div', { class: 'review' },
        h('div', { class: 'top-line' }, h('span', { dir: 'auto' }, r.name),
          h('span', { class: 'stars', role: 'img', 'aria-label': tp('stars', r.rating) }, [1, 2, 3, 4, 5].map((n) => star(n <= r.rating)))),
        r.comment ? h('p', { dir: 'auto' }, r.comment) : null,
        h('span', { class: 'hint' }, ago(r.created_at))))
      : h('div', { class: 'empty plain' }, h('p', {}, t('no_reviews')))));

  let reviewForm = null;
  if (!isSelf && S.me.user) {
    let rating = mine?.rating || 0;
    const stars = h('div', { class: 'rating-pick', role: 'group', 'aria-labelledby': 'rate-l' });
    const paint = () => stars.replaceChildren(...[1, 2, 3, 4, 5].map((n) =>
      h('button', { type: 'button', 'aria-label': tp('stars', n), 'aria-pressed': String(n === rating), onclick: () => { rating = n; paint(); stars.children[n - 1].focus(); } }, star(n <= rating))));
    paint();
    const comment = h('textarea', { maxlength: '500', name: 'comment' });
    comment.value = mine?.comment || '';
    const sendBtn = h('button', { class: 'btn primary', type: 'submit' }, t('send_review'));
    const ratingField = h('div', { class: 'field' }, h('span', { class: 'lab', id: 'rate-l' }, t('your_rating')), stars);
    reviewForm = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      formErr(reviewForm, null);
      if (!rating) { formErr(reviewForm, t('review_need_rating')); stars.firstChild.focus(); return; }
      if (!validate(reviewForm, [[comment, noContact]])) return;
      try { await busy(sendBtn, () => api('POST', `/workers/${id}/reviews`, { rating, comment: comment.value })); toast(t('review_saved')); go(); } catch (err) { formErr(reviewForm, errMsg(err)); }
    } }, ratingField, field(t('your_comment'), comment), sendBtn);
  }

  const body = [header, gallery, reviewList,
    reviewForm ? [h('div', { class: 'section-head' }, h('h2', {}, t('give_review'))), reviewForm] : null,
    !isSelf && !S.me.user ? h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => requireSignin(`/w/${id}`, 'review') }, t('give_review'))) : null,
    isSelf ? null : h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => shareLink(pageUrl(w), `${t('share_text_other')} ${w.name}, ${tr('trades', w.trade)} · ${tr('cities', w.city)}`) }, icon('share'), t('share')),
      h('button', { class: 'btn text', type: 'button', onclick: () => reportSheet('worker', id) }, t('report')))];
  return page({ nav: 'home', head: pageHead(w.name, '/'), body });
}

async function jobView(id) {
  let data;
  try { data = await api('GET', `/jobs/${id}`); } catch (e) {
    if (e.code === 'not_found') return goneView('jobs', t('job_gone'), '#/jobs', t('see_jobs'));
    return page({ nav: 'jobs', head: pageHead(t('jobs'), '/jobs'), body: errorBox(e, go) });
  }
  const { job: j, isOwner, offers, myOffer, canOffer, hasProfile, isPro, seenAt } = data;
  // Opening the request marks its offers as seen: lower the count on the Account tab now.
  const isNew = (o) => isOwner && o.created_at > (seenAt || 0);
  if (isOwner && j.status === 'open') S.me.newOffers = Math.max(0, (S.me.newOffers || 0) - offers.filter(isNew).length);
  S.title = j.title;

  const info = h('div', {},
    h('div', { class: 'row' },
      j.urgent ? h('span', { class: 'tag urgent' }, t('urgent')) : null,
      h('span', { class: 'tag ' + (j.status === 'open' ? 'open' : 'closed') }, j.status === 'open' ? t('job_open') : t('job_closed')),
      h('span', {}, ago(j.created_at))),
    h('p', { class: 'where row', style: 'margin-top:12px;font-size:1rem' },
      h('span', { class: 'with-icon' }, tradeIcon(j.trade), tr('trades', j.trade)),
      h('span', { class: 'with-icon' }, icon('pin'), tr('cities', j.city))),
    j.budget ? h('p', { style: 'margin-top:8px' }, t('budget'), ': ', h('b', { class: 'num' }, money(j.budget))) : null,
    j.description ? h('p', { class: 'bio', dir: 'auto' }, j.description) : null,
    j.image_key ? h('img', { class: 'thumb', style: 'margin-top:16px', src: imgUrl(j.image_key), alt: '' }) : null);

  let offerArea = null;
  if (isOwner) {
    offerArea = h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('offers')), h('span', { class: 'sub' }, tp('offers_n', offers.length))),
      h('div', { class: 'list' }, offers.length ? offers.map((o) => h('div', { class: 'card', style: 'display:grid;gap:12px' },
        h('div', { class: 'wmeta', style: 'padding:0' }, avatar(o.name, o.avatar_key),
          h('div', { class: 'who' }, h('a', { href: `#/w/${o.worker_id}` }, h('strong', { dir: 'auto' }, o.name)),
            h('span', { class: 'facts-line' }, `${tr('trades', o.trade)} · ${tr('cities', o.city)}`)),
          h('b', { class: 'price', style: 'font-size:1.25rem' }, money(o.price))),
        o.message ? h('p', { dir: 'auto' }, o.message) : null,
        h('div', { class: 'row' },
          isNew(o) ? h('span', { class: 'tag new' }, t('offer_new')) : null,
          o.verified ? h('button', { class: 'tag verified', type: 'button', onclick: verifiedSheet }, icon('shield'), t('verified')) : null,
          o.rating ? h('span', { class: 'rate' }, star(true), fmt(o.rating)) : null),
        h('a', { class: 'btn wa', href: waLink(o.whatsapp), target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('contact_wa'))))
        : h('div', { class: 'empty plain' }, h('p', {}, t('no_offers')))),
      j.status === 'open'
        ? h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
          const ok = await confirmSheet(t('close_job'), j.title, t('close_job'));
          if (!ok) return;
          try { await api('POST', `/jobs/${id}/close`); go(); } catch (e) { toast(errMsg(e)); }
        } }, t('close_job')))
        : null);
  } else if (j.status !== 'open') {
    offerArea = null;
  } else if (!S.me.user) {
    offerArea = h('div', { class: 'cta-band', style: 'margin-top:24px' }, h('p', {}, t('signin_to_offer')),
      h('button', { class: 'btn primary', type: 'button', onclick: () => requireSignin(`/j/${id}`, 'offer') }, t('signin')));
  } else if (!hasProfile) {
    offerArea = h('div', { class: 'cta-band', style: 'margin-top:24px' }, h('p', {}, t('offer_need_profile')),
      h('a', { class: 'btn primary', href: '#/profile' }, t('create_profile')));
  } else if (canOffer && !isPro) {
    offerArea = h('div', { class: 'cta-band', style: 'margin-top:24px' }, h('p', {}, t('offer_need_pro')),
      h('a', { class: 'btn primary', href: '#/pro' }, t('see_pro')));
  } else if (canOffer) {
    const price = h('input', { type: 'text', inputmode: 'numeric', name: 'price', autocomplete: 'off' });
    const msg = h('textarea', { maxlength: '500', name: 'message' });
    if (myOffer) { price.value = myOffer.price; msg.value = myOffer.message; }
    const btn = h('button', { class: 'btn primary', type: 'submit' }, myOffer ? t('update_offer') : t('send_offer'));
    const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (!validate(form, [[price, needNumber], [msg, noContact]])) return;
      try { await busy(btn, () => api('POST', `/jobs/${id}/offers`, { price: Number(price.value), message: msg.value })); toast(t('offer_sent')); go(); } catch (err) { showApiErr(form, err, { invalid_input: price, no_contact: msg }); }
    } }, field(t('f_price'), price), field(t('f_message'), msg), btn);
    offerArea = h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, myOffer ? t('your_offer') : t('send_offer'))), form);
  }

  const body = [info, offerArea,
    isOwner ? null : h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => reportSheet('job', id) }, t('report')))];
  const head = pageHead(j.title, '/jobs');
  head.querySelector('h1').setAttribute('dir', 'auto');
  return page({ nav: 'jobs', head, body });
}

async function postView(query) {
  S.title = t('post_title');
  const draft = JSON.parse(session.get('draft') || 'null');
  const qs = new URLSearchParams(query || '');
  let trade = draft?.trade || qs.get('trade') || S.filters.trade || '';
  let city = draft?.city || qs.get('city') || S.filters.city || '';
  let imageKey = null;
  const tradeSel = select(tradeOptions(false), trade, (v) => { trade = v; setErr(tradeSel, null); }, { name: 'trade' }, t('choose'));
  const citySel = select(cityOptions(false), city, (v) => { city = v; setErr(citySel, null); }, { name: 'city' }, t('choose'));
  const title = h('input', { type: 'text', maxlength: '100', name: 'title', placeholder: t('f_title_ph'), value: draft?.title || '' });
  const desc = h('textarea', { maxlength: '1500', name: 'description', placeholder: t('f_desc_ph') });
  desc.value = draft?.description || '';
  const budget = h('input', { type: 'text', inputmode: 'numeric', name: 'budget', autocomplete: 'off', value: draft?.budget || '' });
  const urgent = h('input', { type: 'checkbox', name: 'urgent', checked: Boolean(draft?.urgent) });

  const photo = S.me.user
    ? h('div', { class: 'field' }, photoPicker({ label: t('f_photo'), changeLabel: t('f_photo_change'), onDone: (k) => { imageKey = k; } }))
    : null;
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, icon('megaphone'), t('publish'));
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!validate(form, [[tradeSel, needChoice], [citySel, needChoice], [title, allOf(minLen(4, 'err_title_short'), noContact)], [desc, noContact], [budget, optNumber]])) return;
    const body = {
      trade, city, title: title.value.trim(), description: desc.value,
      budget: budget.value ? Number(budget.value) : null, urgent: urgent.checked, image_key: imageKey,
    };
    if (!S.me.user) {
      session.set('draft', JSON.stringify(body));
      requireSignin('/post', 'post');
      return;
    }
    try {
      const out = await busy(btn, () => api('POST', '/jobs', body));
      session.del('draft');
      toast(t('job_posted'));
      location.hash = `/j/${out.id}`;
    } catch (err) { showApiErr(form, err); }
  } },
  draft && S.me.user ? h('p', { class: 'form-note', role: 'status' }, t('post_draft_restored')) : null,
  field(t('f_trade'), tradeSel),
  field(t('f_city'), citySel),
  field(t('f_title'), title),
  field(t('f_desc'), desc, { hint: t('f_desc_hint') }),
  field(t('f_budget'), budget),
  h('label', { class: 'check' }, urgent, h('span', {}, t('f_urgent'))),
  photo,
  S.me.user ? null : h('p', { class: 'hint' }, t('post_signin_note')),
  btn);
  return page({ nav: 'post', head: pageHead(t('post_title'), null), body: h('div', { class: 'narrow' }, h('p', { class: 'lead' }, t('post_sub')), form) });
}

function afterSignin() {
  return loadMe().then(async () => {
    const pending = session.get('pendingProfile');
    session.del('pendingProfile');
    if (pending) {
      try { S.me = await api('PUT', '/profile', JSON.parse(pending)); toast(t('profile_created')); } catch (e) { toast(errMsg(e)); }
    }
    const next = session.get('next') || '/me';
    session.del('next');
    session.del('why');
    if (location.hash === '#' + next) go(); else location.hash = next;
  });
}

let gsiLoading;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  gsiLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
  return gsiLoading;
}

async function mountGoogle(box) {
  try {
    await loadGoogle();
    window.google.accounts.id.initialize({
      client_id: S.config.googleClientId,
      callback: async (resp) => {
        try { await api('POST', '/auth/google', { credential: resp.credential }); await afterSignin(); } catch (e) { toast(errMsg(e)); }
      },
    });
    window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', width: Math.min(340, box.clientWidth || 300), locale: S.lang });
  } catch { box.remove(); }
}

function forgotSheet() {
  const support = S.config.support;
  openSheet(t('forgot_title'), () => h('div', { class: 'stack' },
    S.config.phone ? h('p', {}, t('forgot_phone')) : null,
    support ? [h('p', {}, t('forgot_support')), h('a', { class: 'btn wa', href: waLink(support), target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('footer_support'))] : null,
    !S.config.phone && !support ? h('p', {}, t('forgot_none')) : null));
}

function consentLine() {
  return h('p', { class: 'consent' }, t('consent_pre'), ' ', h('a', { href: '#/terms' }, t('consent_terms')), ' ', t('consent_and'), ' ',
    h('a', { href: '#/privacy' }, t('consent_privacy')), '.');
}

function accountPanel(signup, { prefill = '' } = {}) {
  let tab = S.config.phone ? 'phone' : 'password';
  const holder = h('div', { class: 'card form' });
  const googleBox = h('div', { class: 'google-box' });

  function passwordForm() {
    const name = h('input', { type: 'text', autocomplete: 'name', maxlength: '60', name: 'name' });
    const id = h('input', { type: 'text', autocomplete: 'username', inputmode: 'email', name: 'login', placeholder: t('login_id_ph'), value: prefill, dir: 'ltr' });
    const pw = h('input', { type: 'password', autocomplete: signup ? 'new-password' : 'current-password', name: 'pw' });
    const btn = h('button', { class: 'btn primary block', type: 'submit' }, signup ? t('signup') : t('signin'));
    const form = h('form', { class: 'form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const rules = [[id, needId], [pw, signup ? minLen(8, 'err_pw_short') : need]];
      if (signup) rules.unshift([name, allOf(minLen(2, 'err_name_short'), noContact)]);
      if (!validate(form, rules)) return;
      const ident = id.value.trim();
      const body = signup ? { name: name.value.trim(), id: ident, password: pw.value } : { id: ident, password: pw.value };
      try {
        const out = await busy(btn, () => api('POST', signup ? '/auth/register' : '/auth/login', body));
        // Sign-up with a code to check: the account is created on the next screen.
        if (out?.verify) { const prev = [...holder.childNodes]; holder.replaceChildren(verifyForm(out, body, prev)); return; }
        await afterSignin();
      } catch (err) { showApiErr(form, err, { email_taken: id, phone_taken: id, mail_unavailable: id }); }
    } },
    signup ? field(t('name'), name) : null,
    field(t('login_id'), id, { hint: t('login_id_hint') }),
    field(t('password'), pw, { hint: signup ? t('pw_hint') : null }),
    btn,
    signup ? consentLine() : h('button', { class: 'btn text', type: 'button', onclick: forgotSheet, 'aria-haspopup': 'dialog' }, t('forgot')));
    return form;
  }

  // Second step of a password sign-up: the code sent by SMS or e-mail.
  function verifyForm(sent, body, back) {
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', name: 'code', dir: 'ltr' });
    if (sent.dev_code) code.value = sent.dev_code;
    const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('verify_btn'));
    const kind = sent.verify === 'sms' ? 'sms' : 'email';
    const resend = h('button', { class: 'btn text', type: 'button', onclick: async () => {
      try { const out = await busy(resend, () => api('POST', '/auth/register', body)); if (out.dev_code) code.value = out.dev_code; toast(t('code_sent')); } catch (e) { toast(errMsg(e)); }
    } }, t('resend_code'));
    const form = h('form', { class: 'form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (!validate(form, [[code, (v) => (/^\d{6}$/.test(v.trim()) ? null : 'err_otp_invalid')]])) return;
      try {
        await busy(btn, () => api('POST', '/auth/register/verify', { id: body.id, code: code.value.trim() }));
        await afterSignin();
      } catch (err) { showApiErr(form, err, { otp_invalid: code, otp_expired: code }); }
    } },
    h('h2', { class: 'sub-title' }, t(kind === 'sms' ? 'verify_t_sms' : 'verify_t_email')),
    h('p', {}, t(kind === 'sms' ? 'verify_sms' : 'verify_email', { to: '\u2068' + body.id + '\u2069' }),
      ' ', h('button', { class: 'btn text inline', type: 'button', onclick: () => { holder.replaceChildren(...back); holder.querySelector('[name=login]')?.focus(); } }, t('change_id'))),
    field(t('code6'), code),
    btn,
    resend);
    setTimeout(() => code.focus(), 0);
    return form;
  }

  function phoneForm() {
    const phone = h('input', { type: 'tel', autocomplete: 'tel', inputmode: 'tel', name: 'phone', placeholder: t('phone_ph'), value: prefill && isPhone(prefill) ? prefill : '', dir: 'ltr' });
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', name: 'code', dir: 'ltr' });
    const name = h('input', { type: 'text', maxlength: '60', autocomplete: 'name', name: 'name' });
    const codeField = field(t('code'), code);
    const nameField = field(t('name'), name);
    codeField.hidden = true;
    nameField.hidden = true;
    const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('send_code'));
    let sent = false;
    const form = h('form', { class: 'form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (!sent) {
        if (!validate(form, [[phone, needPhone]])) return;
        try {
          const out = await busy(btn, () => api('POST', '/auth/phone/start', { phone: phone.value }));
          sent = true;
          codeField.hidden = false;
          btn.lastChild.textContent = t('verify');
          toast(t('code_sent'));
          if (out.dev_code) code.value = out.dev_code;
          code.focus();
        } catch (err) { showApiErr(form, err, { invalid_input: phone }); }
        return;
      }
      if (!validate(form, [[code, (v) => (/^\d{6}$/.test(v) ? null : 'err_otp_invalid')], ...(nameField.hidden ? [] : [[name, allOf(minLen(2, 'err_name_short'), noContact)]])])) return;
      try {
        const out = await busy(btn, () => api('POST', '/auth/phone/verify', { phone: phone.value, code: code.value, name: name.value }));
        if (out.needs_name) {
          nameField.hidden = false;
          name.focus();
          formErr(form, t('new_account_name'));
          return;
        }
        await afterSignin();
      } catch (err) { showApiErr(form, err, { otp_invalid: code, otp_expired: code }); }
    } }, field(t('phone'), phone, { hint: t('phone_hint') }), codeField, nameField, btn, signup ? consentLine() : null);
    return form;
  }

  function draw() {
    const tabs = [];
    if (S.config.phone) tabs.push(['phone', t('tab_phone')]);
    tabs.push(['password', t('tab_password')]);
    const nodes = [];
    if (tabs.length > 1) {
      nodes.push(h('div', { class: 'seg', role: 'group' }, tabs.map(([k, label]) => h('button', {
        type: 'button', 'aria-pressed': String(tab === k), onclick: () => { tab = k; draw(); },
      }, label))));
    }
    nodes.push(tab === 'password' ? passwordForm() : phoneForm());
    holder.replaceChildren(...nodes);
  }
  draw();

  const box = h('div', { class: 'stack' }, holder);
  if (S.config.googleClientId) {
    box.append(h('div', { class: 'divider' }, t('or')), googleBox);
    setTimeout(() => mountGoogle(googleBox), 0);
  }
  return box;
}

const NAV_FOR_NEXT = (next) => (next?.startsWith('/post') ? 'post' : next?.startsWith('/j') ? 'jobs' : next?.startsWith('/w') ? 'home' : 'me');

async function signinView() {
  if (S.me.user) { location.hash = '/me'; return null; }
  session.del('pendingProfile');
  S.title = t('signin');
  const why = session.get('why');
  const next = session.get('next');
  // Back returns to the page that asked for sign-in, unless that page itself needs an account.
  const back = next && !/^\/(me|profile)/.test(next) ? next : (next ? '/' : null);
  return page({ nav: NAV_FOR_NEXT(next), head: pageHead(t('signin'), back), body: h('div', { class: 'narrow stack' },
    why ? h('p', { class: 'form-note' }, t('why_' + why)) : null,
    accountPanel(false),
    h('p', {}, t('no_account'), ' ', h('a', { href: '#/join' }, t('signup')))) });
}

function joinCard(href, ic, title, sub) {
  return h('a', { class: 'link-row', href },
    h('span', { class: 'badge-ic' }, ic),
    h('div', { style: 'flex:1' }, h('div', { class: 't' }, title), h('div', { class: 's' }, sub)),
    h('span', { class: 'flip' }, icon('chevron')));
}

async function joinView() {
  if (S.me.user) { location.hash = '/me'; return null; }
  session.del('pendingProfile');
  S.title = t('join_title');
  const body = h('div', { class: 'narrow' },
    h('p', { class: 'lead' }, t('join_sub')),
    joinCard('#/join/client', icon('search'), t('join_client'), t('join_client_sub')),
    joinCard('#/join/worker', tradeIcon('other'), t('join_worker'), t('join_worker_sub')),
    h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn text', href: '#/signin', style: 'padding:0' }, t('have_account'))));
  return page({ nav: 'me', head: pageHead(t('join_title'), null), body });
}

async function joinClientView() {
  if (S.me.user) { location.hash = '/post'; return null; }
  session.del('pendingProfile');
  if (!session.get('next')) session.set('next', '/post');
  S.title = t('join_client');
  return page({ nav: 'me', head: pageHead(t('join_client'), '/join'), body: h('div', { class: 'narrow' },
    h('p', { class: 'lead' }, t('join_client_sub')),
    accountPanel(true),
    h('p', { style: 'margin-top:16px' }, h('a', { href: '#/signin' }, t('have_account')))) });
}

function stepsBar(n, total, label) {
  return h('div', { class: 'steps' },
    h('div', { class: 'bars', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, i) => h('i', { class: i < n ? 'on' : '' }))),
    h('span', {}, t('step_of', { a: fmt(n), b: fmt(total) }), ' · ', label));
}

async function joinWorkerView() {
  if (S.me.user) { location.hash = '/profile'; return null; }
  S.title = t('join_worker');
  const saved = JSON.parse(session.get('joinWork') || 'null');
  const work = saved || { trade: S.filters.trade || '', city: S.filters.city || '', years: '', whatsapp: '', step: 1 };
  const keep = () => session.set('joinWork', JSON.stringify(work));
  const slot = h('div', { class: 'stack' });
  const steps = (n) => stepsBar(n, 3, n === 1 ? t('step_work') : t('step_account'));

  function stepWork() {
    work.step = 1; keep();
    const tradeSel = select(tradeOptions(false), work.trade, (v) => { work.trade = v; keep(); }, { name: 'trade' }, t('choose'));
    const citySel = select(cityOptions(false), work.city, (v) => { work.city = v; keep(); }, { name: 'city' }, t('choose'));
    const years = h('input', { type: 'text', inputmode: 'numeric', name: 'years', value: work.years, autocomplete: 'off' });
    const wa = h('input', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', name: 'whatsapp', placeholder: t('phone_ph'), value: work.whatsapp, dir: 'ltr' });
    const form = h('form', { class: 'card form', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      if (!validate(form, [[tradeSel, needChoice], [citySel, needChoice], [years, optNumber], [wa, needPhone]])) return;
      work.years = years.value;
      work.whatsapp = wa.value;
      stepAccount();
    } },
    field(t('f_trade'), tradeSel),
    field(t('f_city'), citySel),
    field(t('f_years'), years),
    field(t('f_wa'), wa, { hint: t('phone_hint') }),
    h('button', { class: 'btn primary block', type: 'submit' }, t('cont')));
    slot.replaceChildren(steps(1), form, h('a', { href: '#/signin' }, t('have_account')));
  }

  function stepAccount() {
    work.step = 2; keep();
    session.set('pendingProfile', JSON.stringify({
      trade: work.trade, city: work.city, years: Number(work.years || 0), whatsapp: work.whatsapp, bio: '', avatar_key: null,
    }));
    session.set('next', '/pro?new=1');
    slot.replaceChildren(steps(2),
      h('button', { class: 'btn ghost small', type: 'button', onclick: stepWork, style: 'justify-self:start' }, h('span', { class: 'flip' }, icon('back')), t('back')),
      accountPanel(true, { prefill: work.whatsapp }));
    root.querySelector('main h1')?.focus();
  }

  if (work.step === 2 && work.trade && work.whatsapp) stepAccount(); else stepWork();
  return page({ nav: 'me', head: pageHead(t('join_worker'), '/join'), body: h('div', { class: 'narrow' }, h('p', { class: 'lead' }, t('join_worker_sub')), slot) });
}

async function meView() {
  if (requireSignin('/me', 'me')) return null;
  const { user, profile } = S.me;
  S.title = t('nav_me');
  let jobs; let offers;
  try { [jobs, offers] = await Promise.all([api('GET', '/my/jobs'), api('GET', '/my/offers')]); } catch (e) {
    return page({ nav: 'me', head: pageHead(t('hello', { name: user.name }), null), body: errorBox(e, go) });
  }

  S.me.newOffers = jobs.items.reduce((n, j) => n + (j.status === 'open' ? j.new_offers || 0 : 0), 0);
  const until = S.me.pro?.until || 0;
  const nowS = Date.now() / 1000;
  const proNote = !profile || !until ? null
    : S.me.pro.active && until - nowS < 7 * 86400
      ? h('div', { class: 'form-note stack', style: 'gap:10px;margin-bottom:8px' }, h('strong', {}, t('pro_ending', { d: fmtDate(until) })), h('a', { class: 'btn primary small', href: '#/pro', style: 'justify-self:start' }, t('renew')))
      : !S.me.pro.active && nowS - until < 30 * 86400
        ? h('div', { class: 'form-note stack', style: 'gap:10px;margin-bottom:8px' }, h('strong', {}, t('pro_ended', { d: fmtDate(until) })), h('a', { class: 'btn primary small', href: '#/pro', style: 'justify-self:start' }, t('renew')))
        : null;
  const workerBlock = profile
    ? h('div', {}, proNote,
      h('a', { class: 'link-row', href: `#/w/${user.id}` }, h('div', {}, h('div', { class: 't' }, t('view_page')), h('div', { class: 's' }, `${tr('trades', profile.trade)} · ${tr('cities', profile.city)}`)), h('span', { class: 'flip' }, icon('chevron'))),
      h('a', { class: 'link-row', href: '#/profile' }, h('div', { class: 't' }, t('edit_profile')), h('span', { class: 'flip' }, icon('chevron'))),
      h('a', { class: 'link-row', href: '#/share' },
        h('div', { class: 'with-icon' }, h('span', { class: 'badge-ic' }, icon('share')),
          h('div', {}, h('div', { class: 't' }, t('share_title')), h('div', { class: 's' }, t('share_sub')))),
        h('span', { class: 'flip' }, icon('chevron'))),
      h('a', { class: 'link-row', href: '#/pro' },
        h('div', {}, h('div', { class: 't' }, t('my_plan')),
          h('div', { class: 's' }, S.me.pro?.active ? t('pro_until', { d: fmtDate(S.me.pro.until) }) : t('plan_free_sub'))),
        h('span', { class: 'flip' }, icon('chevron'))))
    : h('div', { class: 'cta-band' }, h('h3', {}, t('offer_work')), h('p', {}, t('offer_work_sub')), h('a', { class: 'btn primary', href: '#/profile' }, t('create_profile')));

  const body = [
    S.me.isAdmin ? h('a', { class: 'link-row', href: '#/admin', style: 'margin-bottom:8px' }, h('div', { class: 't' }, t('admin_title')), h('span', { class: 'flip' }, icon('chevron'))) : null,
    workerBlock,
    h('div', { class: 'section-head' }, h('h2', {}, t('my_jobs')), h('a', { class: 'btn text', href: '#/post' }, t('post_title'))),
    jobs.items.length ? h('div', { class: 'list two' }, jobs.items.map((j) => jobCard(j, true))) : h('div', { class: 'empty plain' }, h('p', {}, t('none_yet'))),
    profile ? [h('div', { class: 'section-head' }, h('h2', {}, t('my_offers'))),
      offers.items.length
        ? h('div', {}, offers.items.map((o) => h('a', { class: 'link-row', href: `#/j/${o.job_id}` },
          h('div', {}, h('div', { class: 't', dir: 'auto' }, o.title), h('div', { class: 's' }, `${tr('trades', o.trade)} · ${tr('cities', o.city)}`)),
          h('b', { class: 'price' }, money(o.price)))))
        : h('div', { class: 'empty plain' }, h('p', {}, t('none_yet')))] : null,
    h('div', { class: 'section-head' }, h('h2', {}, t('language'))),
    langSwitchLight(),
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
      try { await api('POST', '/auth/logout'); } catch { /* ignore */ }
      S.me = { user: null };
      location.hash = '/';
    } }, t('logout'))),
  ];
  return page({ nav: 'me', head: pageHead(t('hello', { name: user.name }), null), body });
}

function langSwitchLight() {
  return h('div', { class: 'seg', role: 'group', 'aria-label': t('lang_label') },
    LANGS.map((l) => h('button', { type: 'button', lang: l.code, 'aria-pressed': String(S.lang === l.code), onclick: () => setLang(l.code) }, l.name)));
}

async function profileView() {
  if (requireSignin('/profile', 'me')) return null;
  const existing = S.me.profile;
  S.title = t('profile_title');
  const p = {
    trade: existing?.trade || '',
    city: existing?.city || '',
    avatar: existing?.avatar_key || null,
  };
  const tradeSel = select(tradeOptions(false), p.trade, (v) => { p.trade = v; }, { name: 'trade' }, t('choose'));
  const citySel = select(cityOptions(false), p.city, (v) => { p.city = v; }, { name: 'city' }, t('choose'));
  const bio = h('textarea', { maxlength: '600', name: 'bio', placeholder: t('f_bio_ph') });
  bio.value = existing?.bio || '';
  const years = h('input', { type: 'text', inputmode: 'numeric', name: 'years', autocomplete: 'off' });
  years.value = existing?.years ?? '';
  const wa = h('input', { type: 'tel', inputmode: 'tel', name: 'whatsapp', placeholder: t('phone_ph'), autocomplete: 'tel', dir: 'ltr' });
  wa.value = existing?.whatsapp || S.me.user.phone || '';

  const avatarPick = photoPicker({
    label: t('f_avatar'), changeLabel: t('f_avatar'), max: 600, current: p.avatar,
    onDone: (k) => { p.avatar = k; }, render: (k) => avatar(S.me.user.name, k, true),
  });

  const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('save'));
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!validate(form, [[tradeSel, needChoice], [citySel, needChoice], [bio, noContact], [years, optNumber], [wa, needPhone]])) return;
    try {
      S.me = { ...(await busy(btn, () => api('PUT', '/profile', {
        trade: p.trade, city: p.city, bio: bio.value, years: Number(years.value || 0), whatsapp: wa.value, avatar_key: p.avatar,
      }))) };
      toast(t('saved'));
      go();
    } catch (err) { showApiErr(form, err, { no_contact: bio }); }
  } },
  h('div', { class: 'field' }, avatarPick),
  field(t('f_trade'), tradeSel),
  field(t('f_city'), citySel),
  field(t('f_bio'), bio),
  field(t('f_years'), years),
  field(t('f_wa'), wa, { hint: t('phone_hint') }),
  btn);

  let gallery = null;
  if (existing) {
    const items = S.me.portfolio || [];
    const add = photoPicker({ label: t('add_photo'), changeLabel: t('add_photo'), onDone: async (key) => {
      await api('POST', '/portfolio', { image_key: key, caption: '' });
      S.me = await api('GET', '/me');
      go();
    }, render: () => null });
    const pro = Boolean(S.me.pro?.active);
    const limit = pro ? S.config.pro.proPhotos : S.config.pro.freePhotos;
    const full = items.length >= limit;
    gallery = h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('portfolio')), h('span', { class: 'sub' }, `${fmt(Math.min(items.length, limit))} / ${fmt(limit)}`)),
      items.length ? h('div', { class: 'manage-photos' }, items.map((it) => h('figure', {},
        h('img', { src: imgUrl(it.image_key), alt: '', loading: 'lazy' }),
        h('button', { type: 'button', 'aria-label': t('delete_photo'), onclick: async () => {
          if (!(await confirmSheet(t('delete_photo'), t('confirm_delete'), t('delete')))) return;
          try { await api('DELETE', `/portfolio/${it.id}`); S.me = await api('GET', '/me'); go(); } catch (e) { toast(errMsg(e)); }
        } }, icon('x'))))) : h('div', { class: 'empty plain' }, h('p', {}, t('no_photos'))),
      full && !pro
        ? h('div', { class: 'cta-band', style: 'margin-top:16px' },
          h('p', {}, t('photos_need_pro', { n: fmt(S.config.pro.freePhotos), m: fmt(S.config.pro.proPhotos) })),
          h('a', { class: 'btn primary', href: '#/pro' }, t('see_pro')))
        : full ? null : h('div', { class: 'actions' }, add));
  }
  return page({ nav: 'me', head: pageHead(t('profile_title'), '/me'), body: h('div', {}, h('div', { class: 'narrow' }, form), gallery) });
}

/* ---------- Maalem Pro ---------- */

async function loadBilling(backHref) {
  try { return [await api('GET', '/billing'), null]; } catch (e) {
    return [null, page({ nav: 'me', head: pageHead(t('pro_title'), backHref), body: errorBox(e, go) })];
  }
}

async function proView(query) {
  if (requireSignin('/pro', 'me')) return null;
  if (!S.me.profile) { location.hash = '/profile'; return null; }
  const isNew = new URLSearchParams(query || '').has('new');
  S.title = t('pro_title');
  const [b, failed] = await loadBilling('/me');
  if (failed) return failed;
  const P = S.config.pro;
  const yes = () => h('span', { class: 'mark ok', role: 'img', 'aria-label': t('yes') }, icon('check'));
  const no = () => h('span', { class: 'mark no', role: 'img', 'aria-label': t('no') }, icon('minus'));
  const rows = [
    [t('row_listed'), yes(), yes()],
    [t('row_photos'), fmt(P.freePhotos), fmt(P.proPhotos)],
    [t('row_wa'), yes(), yes()],
    [t('row_requests'), no(), yes()],
    [t('row_top'), no(), yes()],
    [t('row_badge'), no(), yes()],
  ];
  const table = h('table', { class: 'plans' },
    h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col' }, t('plan_free')), h('th', { scope: 'col', class: 'pro' }, t('plan_pro')))),
    h('tbody', {},
      rows.map(([label, free, pro]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, free), h('td', { class: 'pro' }, pro))),
      h('tr', { class: 'price-row' }, h('th', { scope: 'row' }, t('row_price')),
        h('td', {}, h('b', {}, money(0))),
        h('td', { class: 'pro' }, h('b', {}, money(b.prices.month)), h('span', { class: 'per' }, t('per_month'))))));

  const status = b.pro.active ? h('div', { class: 'form-note' }, h('strong', {}, t('pro_until', { d: fmtDate(b.pro.until) }))) : null;
  const offer = b.bonus
    ? h('div', { class: 'offer' }, icon('spark'), h('div', {}, h('strong', {}, t('bonus_t')), h('p', {}, t('bonus_offer'))))
    : null;

  // Monthly or yearly: the yearly card shows what it saves against twelve months.
  const save = b.prices.month * 12 - b.prices.year;
  const perMonth = Math.round(b.prices.year / 12);
  const planCard = (plan, checked) => h('label', { class: 'plan-pick' },
    h('input', { type: 'radio', name: 'plan', value: plan, checked }),
    h('span', { class: 'pp-body' },
      h('span', { class: 'pp-top' },
        h('strong', {}, t(plan === 'year' ? 'plan_year' : 'plan_month')),
        h('span', { class: 'pp-price' }, h('b', { class: 'price' }, money(b.prices[plan])), h('span', { class: 'per' }, t(plan === 'year' ? 'per_year' : 'per_month')))),
      plan === 'year' && save > 0 ? h('span', { class: 'pp-sub' }, t('year_save', { m: money(perMonth), s: money(save) })) : null,
      b.bonus ? h('span', { class: 'pp-bonus' }, icon('spark'), t(plan === 'year' ? 'bonus_year_l' : 'bonus_month_l', { p: money(b.prices[plan]) })) : null));
  const picker = h('fieldset', { class: 'plan-picker' }, h('legend', { class: 'sub-title' }, t('choose_plan')),
    planCard('month', true), planCard('year', false));
  const chosen = () => picker.querySelector('input:checked')?.value || 'month';
  const goBtn = h('a', { class: 'btn primary block', href: '#/pro/pay?plan=month' });
  const syncBtn = () => {
    const plan = chosen();
    goBtn.href = `#/pro/pay?plan=${plan}`;
    goBtn.textContent = t('pay_continue', { p: money(b.prices[plan]) });
  };
  picker.addEventListener('change', syncBtn);
  syncBtn();

  const actions = h('div', { class: 'stack', style: 'gap:8px' }, goBtn);
  if (!b.pro.active) actions.append(h('a', { class: 'btn text block', href: isNew ? `#/w/${S.me.user.id}` : '#/me' }, t('stay_free')));
  actions.append(h('p', { class: 'hint', style: 'text-align:center' }, t('pro_renew_note')));

  return page({ nav: 'me', head: pageHead(t('pro_title'), isNew ? null : '/me'),
    body: h('div', { class: 'narrow stack' },
      isNew ? stepsBar(3, 3, t('step_plan')) : null,
      h('p', { class: 'lead', style: 'margin:0' }, t('pro_lead')),
      status, table, offer, picker, actions) });
}

async function payView(query) {
  if (requireSignin('/pro/pay', 'me')) return null;
  if (!S.me.profile) { location.hash = '/profile'; return null; }
  S.title = t('pay_title');
  const [b, failed] = await loadBilling('/pro');
  if (failed) return failed;
  const code = b.code;
  const support = S.config.support;
  const plan = new URLSearchParams(query || '').get('plan') === 'year' ? 'year' : 'month';
  const planName = t(plan === 'year' ? 'plan_year' : 'plan_month');
  const receipt = encodeURIComponent(t('wa_receipt', { c: code, p: `${planName} · ${money(b.prices[plan])}` }));

  const copyBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('copy'), title: t('copy'), onclick: async () => {
    try { await navigator.clipboard.writeText(code); toast(t('copied')); } catch { getSelection().selectAllChildren(codeEl); }
  } }, icon('copy'));
  const codeEl = h('b', { class: 'mono', dir: 'ltr' }, code);
  const summary = h('div', { class: 'card stack', style: 'gap:10px' },
    h('div', { class: 'pay-line' }, h('strong', {}, t(plan === 'year' ? 'pay_year' : 'pay_month')), h('b', { class: 'price' }, money(b.prices[plan]))),
    b.bonus ? h('p', { class: 'pp-bonus' }, icon('spark'), t('pay_bonus')) : null,
    h('a', { class: 'text-link', href: '#/pro' }, t('change_plan')),
    h('p', { class: 'hint' }, t('pay_code_l')),
    h('div', { class: 'pay-code' }, codeEl, copyBtn));

  const pendingNote = h('div', { 'aria-live': 'polite' }, b.pending ? h('div', { class: 'form-note' }, t('pay_pending')) : null);
  const showPending = () => pendingNote.replaceChildren(h('div', { class: 'form-note' }, t('pay_pending')));

  let ways;
  let paid = null;
  if (b.pay) {
    const way = (ic, title, lines) => h('div', { class: 'way' }, h('span', { class: 'badge-ic' }, icon(ic)), h('div', {}, h('strong', {}, title), lines));
    ways = [
      h('h2', { class: 'sub-title' }, t('how_pay')),
      h('div', { class: 'stack', style: 'gap:8px' },
        b.pay.rib ? way('bank', t('pay_bank'), [
          h('span', { class: 'mono', dir: 'ltr' }, 'RIB ' + b.pay.rib),
          b.pay.bank ? h('span', { class: 'hint' }, t('pay_bank_name', { b: b.pay.bank })) : null,
          h('span', { class: 'hint' }, t('pay_to', { n: b.pay.name })),
          h('span', { class: 'hint' }, t('pay_ref', { c: code }))]) : null,
        way('cash', t('pay_cash'), [
          h('span', { class: 'hint' }, t('pay_cash_hint')),
          h('span', { class: 'hint' }, t('pay_to', { n: b.pay.name })),
          h('span', { class: 'hint' }, t('pay_ref', { c: code }))])),
    ];
    const methods = (b.pay.rib ? ['bank', 'cash'] : ['cash']);
    const radios = h('fieldset', { class: 'radio-list' }, h('legend', {}, t('paid_how')),
      methods.map((m, i) => h('label', {}, h('input', { type: 'radio', name: 'method', value: m, checked: i === 0 }), h('span', {}, t(m === 'bank' ? 'pay_bank' : 'pay_cash')))));
    const claim = () => api('POST', '/billing/claim', { plan, method: radios.querySelector('input:checked')?.value || methods[0] });
    // With a support number the receipt goes to WhatsApp in a new tab; the notice is recorded at the same time.
    const btn = support
      ? h('a', { class: 'btn wa block', href: `https://wa.me/${support}?text=${receipt}`, target: '_blank', rel: 'noopener noreferrer',
        onclick: () => { claim().then(showPending, (e) => toast(errMsg(e))); } }, icon('wa'), t('i_paid'))
      : h('button', { class: 'btn primary block', type: 'button', onclick: async () => {
        try { await busy(btn, claim); showPending(); } catch (e) { toast(errMsg(e)); }
      } }, t('i_paid_plain'));
    paid = h('div', { class: 'stack', style: 'margin-top:24px' }, radios, btn, h('p', { class: 'hint' }, t('pay_note')));
  } else {
    ways = h('div', { class: 'form-note', style: 'margin-top:16px' }, t('pay_missing'),
      support ? h('div', { style: 'margin-top:12px' }, h('a', { class: 'btn wa', href: `https://wa.me/${support}?text=${receipt}`, target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('footer_support'))) : null);
  }
  return page({ nav: 'me', head: pageHead(t('pay_title'), '/pro'), body: h('div', { class: 'narrow' }, pendingNote, summary, ways, paid) });
}

/* ---------- sharing a maalem page ---------- */

// Readable addresses, the same as functions/_lib/seo.js builds on the server.
const slugify = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const tradeSlug = (k) => (k && k !== 'other' ? slugify(dict.fr.trades[k]) : '');
const citySlug = (k) => (k && k !== 'other' ? slugify(dict.fr.cities[k]) : '');
const tradeHref = (trade, city) => (citySlug(city) ? `/${tradeSlug(trade)}/${citySlug(city)}` : `/${tradeSlug(trade)}`);
function workerHref(w) {
  const name = slugify(w.name);
  const has = (part) => part && `-${name}-`.includes(`-${part}-`);
  const words = [name, has(tradeSlug(w.trade)) ? '' : tradeSlug(w.trade), has(citySlug(w.city)) ? '' : citySlug(w.city)].filter(Boolean).join('-');
  return `/maalem/${words ? words + '-' : ''}${w.id}`;
}
const pageUrl = (w) => `${location.origin}${workerHref(w)}`;

// A readable address opened directly (from Google, a shared link or a QR code) maps to an app screen.
const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
function routeFromPath() {
  const parts = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'maalem' && UUID_RE.test(parts[1] || '')) return `/w/${parts[1].match(UUID_RE)[1]}`;
  const trade = (S.config?.trades || []).find((k) => tradeSlug(k) === parts[0]);
  if (trade && parts.length <= 2) {
    const city = parts[1] ? (S.config?.cities || []).find((k) => citySlug(k) === parts[1]) : '';
    S.filters.trade = trade;
    S.filters.q = '';
    if (city) S.filters.city = city;
    return '/';
  }
  return null;
}

// The phone's own share menu when there is one, otherwise copy the link.
async function shareLink(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: 'Maalem', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast(t('link_copied')); } catch { toast(url); }
}

let qrLoading = null;
function loadQr() {
  qrLoading ||= new Promise((resolve, reject) => {
    if (window.qrcode) { resolve(window.qrcode); return; }
    const s = document.createElement('script');
    s.src = '/js/vendor/qrcode.js';
    s.onload = () => resolve(window.qrcode);
    s.onerror = () => { qrLoading = null; reject(new Error('qr')); };
    document.head.append(s);
  });
  return qrLoading;
}

// Black on white with a quiet zone, whatever the theme: scanners need the contrast.
async function qrCanvas(text, px) {
  const qrcode = await loadQr();
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const cell = Math.max(2, Math.floor(px / (n + quiet * 2)));
  const size = cell * (n + quiet * 2);
  const canvas = h('canvas', { width: String(size), height: String(size), role: 'img', 'aria-label': t('qr_title') });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
  return canvas;
}

async function shareView() {
  if (requireSignin('/share', 'me')) return null;
  const { user, profile } = S.me;
  if (!profile) { location.hash = '/profile'; return null; }
  S.title = t('share_title');
  const url = pageUrl({ id: user.id, name: user.name, trade: profile.trade, city: profile.city });
  const text = t('share_text');

  const copyBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('copy'), title: t('copy'), onclick: async () => {
    try { await navigator.clipboard.writeText(url); toast(t('link_copied')); } catch { getSelection().selectAllChildren(linkEl); }
  } }, icon('copy'));
  const linkEl = h('span', { class: 'mono small-mono', dir: 'ltr' }, url);
  const links = h('div', { class: 'card stack', style: 'gap:10px' },
    h('strong', {}, t('share_link')),
    h('div', { class: 'pay-code' }, linkEl, copyBtn),
    h('a', { class: 'btn wa block', href: `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('share_wa')),
    h('a', { class: 'btn ghost block', href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('fb'), t('share_fb')),
    navigator.share ? h('button', { class: 'btn ghost block', type: 'button', onclick: () => shareLink(url, text) }, icon('share'), t('share_more')) : null);

  let qrBox;
  let poster;
  try {
    const qr = await qrCanvas(url, 280);
    const big = await qrCanvas(url, 560);
    const download = h('a', { class: 'btn ghost', href: big.toDataURL('image/png'), download: 'maalem-qr.png' }, icon('download'), t('qr_download'));
    qrBox = h('div', { class: 'card stack', style: 'gap:12px' },
      h('strong', {}, t('qr_title')),
      h('p', { class: 'hint' }, t('qr_lead')),
      h('div', { class: 'qr-wrap' }, qr),
      h('div', { class: 'actions' }, download,
        h('button', { class: 'btn primary', type: 'button', onclick: () => window.print() }, icon('print'), t('qr_print'))));
    // What gets printed: always light, one page.
    poster = h('section', { class: 'poster', 'aria-label': t('qr_print') },
      h('div', { class: 'poster-brand' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Maalem · معلّم'),
      h('h2', { dir: 'auto' }, user.name),
      h('p', { class: 'poster-trade' }, `${tr('trades', profile.trade)} · ${tr('cities', profile.city)}`),
      big.cloneNode(true),
      h('p', { class: 'poster-scan' }, t('poster_scan')),
      h('p', { class: 'poster-url', dir: 'ltr' }, url));
    poster.querySelector('canvas').getContext('2d').drawImage(big, 0, 0);
  } catch {
    qrBox = h('div', { class: 'form-note' }, t('err_server'));
  }

  return page({ nav: 'me', head: pageHead(t('share_title'), '/me'), body: h('div', { class: 'narrow stack' },
    h('p', { class: 'lead', style: 'margin:0' }, t('share_lead')), links, qrBox, poster) });
}

async function adminView() {
  if (requireSignin('/admin', 'me')) return null;
  if (!S.me.isAdmin) return notFoundView();
  S.title = t('admin_title');
  let d; let o;
  try { [d, o] = await Promise.all([api('GET', '/admin/claims'), api('GET', '/admin/overview')]); } catch (e) {
    return page({ nav: 'me', head: pageHead(t('admin_title'), '/me'), body: errorBox(e, go) });
  }
  const now = o.now;
  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); go(); } catch (e) { toast(errMsg(e)); } };
  const ask = async (title, body, okLabel, fn) => { if (await confirmSheet(title, body, okLabel)) await act(fn, t('done')); };
  const waTo = (number, text) => `https://wa.me/${String(number).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  const activate = async (code, plan) => {
    const ok = await confirmSheet(t('admin_confirm_t'), t('admin_confirm_b', { a: money(d.prices[plan]), c: code }), t('admin_confirm_ok'));
    if (!ok) return;
    try { const r = await api('POST', '/admin/activate', { code, plan }); toast(t('pro_started', { d: fmtDate(r.until) })); go(); } catch (e) { toast(errMsg(e)); }
  };
  const planLabel = (plan) => `${t(plan === 'year' ? 'plan_year' : 'plan_month')} · ${money(d.prices[plan])}`;
  const proTag = (u) => (u.pro_until > now ? h('span', { class: 'tag pro' }, t('pro_until', { d: fmtDate(u.pro_until) })) : h('span', { class: 'tag closed' }, t('admin_free')));

  // Buttons any account card can carry.
  const suspendBtn = (u) => (u.id === S.me.user.id ? null : u.suspended
    ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => act(() => api('POST', `/admin/users/${u.id}/unsuspend`), t('done')) }, t('admin_unsuspend'))
    : h('button', { class: 'btn danger small', type: 'button', onclick: () => ask(t('admin_suspend_t'), t('admin_suspend_b', { n: u.name }), t('admin_suspend'), () => api('POST', `/admin/users/${u.id}/suspend`, {})) }, t('admin_suspend')));
  const verifyBtn = (u) => (u.verified
    ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => act(() => api('POST', `/admin/users/${u.id}/verify`, { verified: false }), t('done')) }, t('admin_unverify'))
    : h('button', { class: 'btn ghost small', type: 'button', onclick: () => ask(t('admin_verify_t'), t('admin_verify_b'), t('admin_verify'), () => api('POST', `/admin/users/${u.id}/verify`, { verified: true })) }, t('admin_verify')));

  const resetBox = (u) => {
    const out = h('div', { 'aria-live': 'polite' });
    const btn = h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
      try {
        const r = await busy(btn, () => api('POST', `/admin/users/${u.id}/reset-link`));
        const contact = u.whatsapp || u.phone;
        out.replaceChildren(h('div', { class: 'form-note stack', style: 'gap:8px' },
          h('p', {}, t('admin_reset_made')),
          h('div', { class: 'pay-code' }, h('span', { class: 'mono small-mono', dir: 'ltr' }, r.url),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('copy'), title: t('copy'), onclick: async () => {
              try { await navigator.clipboard.writeText(r.url); toast(t('copied')); } catch { /* select by hand */ }
            } }, icon('copy'))),
          contact ? h('a', { class: 'btn wa small', href: waTo(contact, t('wa_reset', { n: u.name, u: r.url })), target: '_blank', rel: 'noopener noreferrer', style: 'justify-self:start' }, icon('wa'), t('admin_reset_send')) : null));
      } catch (e) { toast(errMsg(e)); }
    } }, t('admin_reset'));
    return [btn, out];
  };

  const accountCard = (u, { top = null, wanted = null, extra = null } = {}) => {
    const [resetBtn, resetOut] = resetBox(u);
    return h('div', { class: 'card stack', style: 'gap:8px' },
      top,
      h('div', { class: 'pay-line' }, h('strong', { dir: 'auto' }, u.name), u.code ? h('b', { class: 'mono', dir: 'ltr' }, u.code) : null),
      h('div', { class: 'row' },
        h('span', {}, u.is_worker ? `${t('admin_worker')} · ${tr('trades', u.trade)} · ${tr('cities', u.city)}` : t('admin_client')),
        h('span', { dir: 'ltr' }, u.whatsapp || u.phone || u.email || '')),
      h('div', { class: 'row' },
        u.is_worker ? proTag(u) : null,
        u.verified ? h('span', { class: 'tag open' }, t('verified')) : null,
        u.suspended ? h('span', { class: 'tag urgent' }, t('admin_suspended')) : null,
        u.created_at ? h('span', {}, t('admin_joined', { a: ago(u.created_at) })) : null),
      wanted ? h('strong', {}, t('admin_wants', { p: planLabel(wanted) })) : null,
      u.bonus ? h('p', { class: 'pp-bonus' }, icon('spark'), t('admin_bonus')) : null,
      u.is_worker && u.code ? h('div', { class: 'actions' },
        ['month', 'year'].map((plan) => h('button', { class: plan === (wanted || 'month') ? 'btn primary small' : 'btn ghost small', type: 'button', onclick: () => activate(u.code, plan) }, t(plan === 'year' ? 'admin_act_year' : 'admin_act_month'))),
        extra) : extra ? h('div', { class: 'actions' }, extra) : null,
      wanted ? null : h('div', { class: 'actions' }, u.is_worker ? verifyBtn(u) : null, resetBtn, suspendBtn(u)),
      wanted ? null : resetOut);
  };

  // 1. Summary
  const tile = (label, value, href) => h(href ? 'a' : 'div', { class: 'stat', href }, h('b', {}, value), h('span', {}, label));
  const stats = h('div', { class: 'stats' },
    tile(t('admin_stat_pro'), fmt(o.stats.pro)),
    tile(t('admin_stat_month'), money(o.stats.month)),
    tile(t('admin_stat_pending'), fmt(o.stats.pending), '#admin-claims'),
    tile(t('admin_stat_reports'), fmt(o.stats.reports), '#admin-reports'));

  // 2. Payments to check
  const claims = d.claims.length
    ? h('div', { class: 'list' }, d.claims.map((k) => accountCard({ ...k, is_worker: 1 }, {
      top: h('div', { class: 'row' }, h('span', { class: 'with-icon' }, icon(k.method === 'bank' ? 'bank' : 'cash'), t(k.method === 'bank' ? 'pay_bank' : 'pay_cash')), h('span', {}, ago(k.created_at))),
      wanted: k.plan,
      extra: h('button', { class: 'btn text', type: 'button', onclick: () => act(() => api('POST', `/admin/claims/${k.id}/reject`)) }, t('admin_reject')),
    })))
    : h('div', { class: 'empty plain' }, h('p', {}, t('admin_none')));

  // 3. Reports
  // Several reports on the same page or request make one card.
  const groups = [];
  for (const r of o.reports) {
    const g = groups.find((x) => x.target_type === r.target_type && x.target_id === r.target_id);
    if (g) g.all.push(r); else groups.push({ ...r, all: [r] });
  }
  const dismiss = (r) => h('button', { class: 'btn text', type: 'button', onclick: () => act(() => Promise.all(r.all.map((x) => api('POST', `/admin/reports/${x.id}/dismiss`))), t('done')) }, t('admin_dismiss'));
  const reportCard = (r) => {
    const head = [
      h('div', { class: 'row' }, h('span', { class: 'tag closed' }, t(r.target_type === 'worker' ? 'admin_report_worker' : 'admin_report_job')),
        r.all.length > 1 ? h('span', { class: 'tag urgent' }, tp('admin_reports_n', r.all.length)) : null,
        h('span', {}, ago(r.all[r.all.length - 1].created_at))),
      h('ul', { class: 'reasons' }, r.all.slice(-5).map((x) => h('li', {}, h('strong', { dir: 'auto' }, '« ', x.reason, ' »'), x.by ? h('span', { class: 'hint' }, ' · ', x.by) : null))),
    ];
    if (!r.target) return h('div', { class: 'card stack', style: 'gap:8px' }, head, h('p', { class: 'hint' }, t('admin_target_gone')), h('div', { class: 'actions' }, dismiss(r)));
    if (r.target_type === 'job') {
      const j = r.target;
      return h('div', { class: 'card stack', style: 'gap:8px' }, head,
        h('div', { class: 'quote' }, h('strong', { dir: 'auto' }, j.title), j.description ? h('p', { dir: 'auto' }, j.description) : null, h('p', { class: 'hint' }, j.owner_name)),
        j.image_key ? h('img', { class: 'thumb', src: imgUrl(j.image_key), alt: '', loading: 'lazy' }) : null,
        h('div', { class: 'actions' },
          j.status !== 'removed' ? h('button', { class: 'btn danger small', type: 'button', onclick: () => ask(t('admin_remove_t'), t('admin_remove_b'), t('admin_remove_job'), () => api('POST', `/admin/jobs/${j.id}/remove`)) }, t('admin_remove_job')) : null,
          h('button', { class: 'btn ghost small', type: 'button', onclick: () => ask(t('admin_suspend_t'), t('admin_suspend_b', { n: j.owner_name }), t('admin_suspend'), () => api('POST', `/admin/users/${j.user_id}/suspend`, {})) }, t('admin_suspend')),
          h('a', { class: 'btn text', href: `#/j/${j.id}` }, t('admin_open_job')),
          dismiss(r)));
    }
    const u = r.target;
    const photos = r.photos.length ? h('div', { class: 'grid3' }, r.photos.map((ph) => h('div', { class: 'admin-photo' },
      h('img', { src: imgUrl(ph.image_key), alt: ph.caption || '', loading: 'lazy' }),
      h('button', { class: 'btn danger small', type: 'button', onclick: () => ask(t('admin_photo_del_t'), t('admin_photo_del_b'), t('admin_photo_del'), () => api('DELETE', `/admin/portfolio/${ph.id}`)) }, t('admin_photo_del'))))) : null;
    return h('div', { class: 'card stack', style: 'gap:8px' }, head,
      h('div', { class: 'pay-line' }, h('strong', { dir: 'auto' }, u.name), h('span', { dir: 'ltr' }, u.whatsapp || u.phone || u.email || '')),
      photos,
      h('div', { class: 'actions' }, suspendBtn(u), h('a', { class: 'btn text', href: `#/w/${u.id}` }, t('admin_open_page')), dismiss(r)));
  };
  const reports = groups.length ? h('div', { class: 'list' }, groups.map(reportCard)) : h('div', { class: 'empty plain' }, h('p', {}, t('admin_reports_none')));

  // 4. Pro ending soon
  const expiring = o.expiring.length
    ? h('div', {}, o.expiring.map((u) => h('div', { class: 'link-row' },
      h('div', {}, h('div', { class: 't', dir: 'auto' }, u.name),
        h('div', { class: 's' }, `${u.code || ''} · ${t(u.pro_until > now ? 'admin_ends' : 'admin_ended', { d: fmtDate(u.pro_until) })}`)),
      u.whatsapp ? h('a', { class: 'btn wa small', href: waTo(u.whatsapp, t('wa_remind', { n: u.name, d: fmtDate(u.pro_until), c: u.code || '' })), target: '_blank', rel: 'noopener noreferrer' }, icon('wa'), t('admin_remind')) : null)))
    : h('div', { class: 'empty plain' }, h('p', {}, t('admin_expiring_none')));

  // 5. Find any account
  const qIn = h('input', { type: 'text', name: 'q', placeholder: 'MLM-XXXXX · 06… · @', autocomplete: 'off', dir: 'ltr' });
  const found = h('div', { 'aria-live': 'polite' });
  const findBtn = h('button', { class: 'btn primary', type: 'submit' }, t('admin_find'));
  const lookup = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!validate(lookup, [[qIn, need]])) return;
    try {
      const r = await busy(findBtn, () => api('GET', `/admin/lookup?q=${encodeURIComponent(qIn.value.trim())}`));
      found.replaceChildren(accountCard(r.user));
    } catch (err) { setErr(qIn, errMsg(err)); qIn.focus(); }
  } }, field(t('admin_lookup'), qIn, { hint: t('admin_lookup_hint') }), findBtn);

  // 6. Recent payments
  const recent = d.recent.length
    ? h('div', {}, d.recent.map((y) => h('div', { class: 'link-row' },
      h('div', {}, h('div', { class: 't', dir: 'auto' }, y.name || '—'), h('div', { class: 's' }, `${y.code} · ${t(y.plan === 'year' ? 'plan_year' : 'plan_month')} · ${ago(y.created_at)}`)),
      h('b', { class: 'price' }, money(y.amount)))))
    : h('div', { class: 'empty plain' }, h('p', {}, t('none_yet')));

  const section = (id, title, count) => h('div', { class: 'section-head', id }, h('h2', {}, title), count != null ? h('span', { class: 'sub' }, fmt(count)) : null);
  return page({ nav: 'me', head: pageHead(t('admin_title'), '/me'), body: [
    stats,
    h('p', { class: 'hint', style: 'margin-top:8px' }, t('admin_stat_people', { w: fmt(o.stats.workers), u: fmt(o.stats.users) })),
    section('admin-claims', t('admin_claims'), d.claims.length), claims,
    section('admin-reports', t('admin_reports'), groups.length), reports,
    section('admin-expiring', t('admin_expiring'), o.expiring.length), expiring,
    section('admin-find', t('admin_lookup')), h('div', { class: 'narrow' }, lookup, h('div', { style: 'margin-top:12px' }, found)),
    section('admin-recent', t('admin_recent')), recent,
  ] });
}

// Opened from a one-time link the admin sent on WhatsApp.
async function resetView(token) {
  S.title = t('reset_title');
  const pw = h('input', { type: 'password', autocomplete: 'new-password', name: 'pw' });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, t('reset_btn'));
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!validate(form, [[pw, minLen(8, 'err_pw_short')]])) return;
    try {
      await busy(btn, () => api('POST', '/auth/reset', { token, password: pw.value }));
      await loadMe();
      toast(t('reset_done'));
      location.hash = '/me';
    } catch (err) { showApiErr(form, err, { reset_expired: pw }); }
  } }, h('p', {}, t('reset_lead')), field(t('password'), pw, { hint: t('pw_hint') }), btn);
  return page({ nav: 'me', head: pageHead(t('reset_title'), null), body: h('div', { class: 'narrow' }, form) });
}

/* ---------- information pages ---------- */

async function aboutView() {
  S.title = t('about_title');
  const steps = [['search', 'p1', 'how_1_t', 'how_1_s'], ['wa', 'p2', 'how_2_t', 'how_2_s'], ['megaphone', 'p3', 'how_3_t', 'how_3_s']];
  const body = h('div', { class: 'prose' },
    h('section', { class: 'how', style: 'margin:0' }, h('h2', {}, t('about_clients')),
      h('ol', {}, steps.map(([ic, cls, a, b]) => h('li', {}, h('span', { class: 'plate ' + cls }, icon(ic)), h('div', {}, h('strong', {}, t(a)), h('span', {}, t(b))))))),
    h('p', { class: 'free', style: 'color:var(--green-deep);font-weight:600' }, t('about_price')),
    h('h2', {}, t('about_maalems')),
    h('ul', {}, ['about_m1', 'about_m2', 'about_m3'].map((k) => h('li', {}, t(k)))),
    h('h2', {}, t('verified_title')),
    h('p', {}, h('span', { class: 'tag verified', style: 'margin-inline-end:8px' }, icon('shield'), t('verified')), t('verified_body')),
    h('p', {}, t('verified_note')),
    h('div', { class: 'safety' }, h('h2', { style: 'margin:0 0 12px' }, t('about_safety')),
      h('ul', {}, ['safety_1', 'safety_2', 'safety_3', 'safety_4', 'safety_5'].map((k) => h('li', {}, t(k))))),
    S.me.profile ? null : h('a', { class: 'btn primary', href: '#/join/worker', style: 'justify-self:start' }, t('maalem_link')));
  return page({ nav: '', head: pageHead(t('about_title'), ''), body });
}

async function textView(titleKey, parasKey) {
  S.title = t(titleKey);
  return page({ nav: '', head: pageHead(t(titleKey), ''), body: h('div', { class: 'prose' }, t(parasKey).map((p) => h('p', {}, p.replace('{p}', fmt(S.config?.pro?.prices?.month ?? 49)).replace('{y}', fmt(S.config?.pro?.prices?.year ?? 490))))) });
}

async function notFoundView() {
  S.title = t('notfound_title');
  return page({ nav: '', head: null, body: h('div', { class: 'notfound' },
    h('span', { class: 'big', 'aria-hidden': 'true' }, '404'),
    h('h1', { tabindex: '-1' }, t('notfound_title')),
    h('p', {}, t('notfound_body')),
    h('a', { class: 'btn primary', href: '#/' }, t('go_home'))) });
}

/* ---------- router ---------- */

const ROUTES = [
  [/^\/$/, homeView],
  [/^\/jobs$/, jobsView],
  [/^\/w\/([\w-]+)$/, workerView],
  [/^\/j\/([\w-]+)$/, jobView],
  [/^\/post$/, postView, true],
  [/^\/signin$/, signinView],
  [/^\/join$/, joinView],
  [/^\/join\/worker$/, joinWorkerView],
  [/^\/join\/client$/, joinClientView],
  [/^\/me$/, meView],
  [/^\/profile$/, profileView],
  [/^\/pro$/, proView, true],
  [/^\/pro\/pay$/, payView, true],
  [/^\/admin$/, adminView],
  [/^\/share$/, shareView],
  [/^\/reset\/([\w-]+)$/, resetView],
  [/^\/about$/, aboutView],
  [/^\/privacy$/, () => textView('privacy_title', 'privacy_p')],
  [/^\/terms$/, () => textView('terms_title', 'terms_p')],
];

// Form values survive a language switch: they are read by field name before the page is redrawn.
function snapshotForm() {
  const values = {};
  root.querySelectorAll('main input[name], main textarea[name], main select[name]').forEach((el) => {
    if (el.type === 'radio') { if (el.checked) values[el.name] = el.value; return; }
    values[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  });
  return { hash: location.hash, values, scroll: window.scrollY };
}
function restoreForm(keep) {
  for (const [name, v] of Object.entries(keep.values)) {
    const el = root.querySelector(`main [name="${CSS.escape(name)}"]`);
    if (!el || el.closest('[hidden]')) continue;
    if (el.type === 'checkbox') el.checked = v;
    else if (el.value !== v) { el.value = v; if (el.tagName === 'SELECT') el.dispatchEvent(new Event('change')); }
  }
  window.scrollTo(0, keep.scroll);
}

async function go() {
  const ticket = ++S.nav;
  // In-app links are #/… : once the app moves on from a readable address, go back to plain /#/….
  if (location.pathname !== '/' && location.hash) history.replaceState(null, '', '/' + location.hash);
  const fromPath = !location.hash && location.pathname !== '/' ? routeFromPath() : null;
  const [path, query] = (location.hash.slice(1) || fromPath || '/').split('?');
  let view = notFoundView;
  let args = [];
  for (const [re, fn, wantsQuery] of ROUTES) {
    const m = path.match(re);
    if (m) { view = fn; args = wantsQuery ? [query] : m.slice(1); break; }
  }
  S.title = '';
  let node;
  try { node = await view(...args); } catch (e) {
    console.error(e);
    node = page({ nav: '', head: pageHead('', '/'), body: errorBox(e, go) });
  }
  if (ticket !== S.nav || !node) return;
  document.title = S.title ? `${S.title} · ${t('brand')}` : `${t('brand')} · ${t('hero')}`;
  root.replaceChildren(node);
  const keep = S.keep;
  S.keep = null;
  if (keep && keep.hash === location.hash) { restoreForm(keep); return; }
  window.scrollTo(0, 0);
  if (S.rendered) root.querySelector('main h1')?.focus({ preventScroll: true });
  S.rendered = true;
}

function applyLang() {
  const l = LANGS.find((x) => x.code === S.lang);
  document.documentElement.lang = l.code;
  document.documentElement.dir = l.dir;
}

function setLang(code) {
  S.keep = snapshotForm();
  S.lang = code;
  store.set('lang', code);
  applyLang();
  if (!S.config) { boot(); return; }
  go().then(() => root.querySelector(`.langs button[lang="${code}"]`)?.focus());
}

async function loadMe() { S.me = await api('GET', '/me'); }
async function loadConfig() { S.config = await api('GET', '/config'); }

// The shell paints at once; trades and workers fill in when the network answers.
function skeleton() {
  return h('div', { class: 'app', 'aria-busy': 'true' }, siteBar('home'), mainNav('home'),
    h('div', { class: 'wrap' }, h('main', {},
      h('div', { class: 'hero' }, h('h1', {}, t('hero_a'), ' ', h('em', {}, h('span', {}, t('hero_b')))), h('p', {}, t('hero_sub'))),
      h('div', { class: 'skel', style: 'height:52px;margin-bottom:8px' }),
      h('div', { class: 'skel', style: 'height:48px;margin-bottom:16px' }),
      h('div', { class: 'skel-signs' }, Array.from({ length: 9 }, () => h('div', { class: 'skel' }))),
      h('p', { class: 'sr', role: 'status' }, t('loading')))));
}

async function boot() {
  applyLang();
  // A page the server already filled in (maalem, trade, city) stays readable until the app is ready.
  if (!root.querySelector('main.seo')) root.replaceChildren(skeleton());
  try {
    await Promise.all([loadConfig(), loadMe()]);
  } catch (e) {
    root.replaceChildren(h('div', { class: 'app' }, siteBar(''), h('div', { class: 'wrap' }, h('main', {},
      h('div', { class: 'page-top' }, h('h1', {}, t('boot_error'))),
      errorBox(e, boot)))));
    return;
  }
  if (!boot.listening) { window.addEventListener('hashchange', go); boot.listening = true; }
  go();
}

boot();
