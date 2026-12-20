import { dict, LANGS } from './i18n.js';
import { tradeIcon } from './icons.js';
import { watermark } from './watermarks.js';

/* ---------- state and helpers ---------- */

const root = document.getElementById('app');
const BRAND = 'Maalem';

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
  filters: { trade: '', city: store.get('city') || '' },
  jobFilters: { trade: '', city: store.get('city') || '' },
  tradesOpen: false,
  scrollToList: false,
  nav: 0,
};

const t = (key, vars) => {
  let s = dict[S.lang][key] ?? dict.fr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
};
const tr = (kind, key) => dict[S.lang][kind]?.[key] ?? key;
const fmt = (n) => new Intl.NumberFormat(S.lang === 'ar' ? 'ar-MA-u-nu-latn' : S.lang).format(n);
const offersLabel = (n) => (n === 1 ? t('offer_1') : t('offers_n', { n }));
const money = (n) => `${fmt(n)} ${t('dh')}`;

function ago(sec) {
  const diff = Math.round(sec - Date.now() / 1000);
  const rtf = new Intl.RelativeTimeFormat(S.lang === 'ar' ? 'ar-MA-u-nu-latn' : S.lang, { numeric: 'auto' });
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
  list: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
};
function icon(name) {
  const span = document.createElement('span');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstChild;
}
function logoMark() {
  const span = document.createElement('span');
  span.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="6" y="6" width="20" height="20" fill="#3d6bff" transform="rotate(45 16 16)"/><rect x="12" y="12" width="8" height="8" fill="#ffffff" transform="rotate(45 16 16)"/></svg>';
  return span.firstChild;
}

let toastTimer;
function toast(msg, bad = false) {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const el = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, msg);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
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
  for (const [size, quality] of [[max, 0.82], [1000, 0.7], [800, 0.6], [600, 0.55]]) {
    blob = await toJpeg(file, Math.min(size, max), quality);
    if (blob && blob.size <= 800_000) break;
  }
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

/* ---------- shared pieces ---------- */

function langSwitch() {
  return h('div', { class: 'langs', role: 'group', 'aria-label': 'Language' },
    LANGS.map((l) => h('button', {
      type: 'button', lang: l.code, 'aria-pressed': String(S.lang === l.code), title: l.name,
      onclick: () => setLang(l.code),
    }, l.short)));
}

function select(options, value, onchange, attrs = {}) {
  const el = h('select', { ...attrs, onchange: (e) => onchange(e.target.value) },
    options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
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

function field(label, control, hint) {
  const id = 'f' + Math.random().toString(36).slice(2, 8);
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
}

function avatar(name, key, big = false) {
  const initial = (name || '?').trim().slice(0, 1).toUpperCase();
  return h('span', { class: 'avatar' + (big ? ' lg' : ''), 'aria-hidden': 'true' },
    key ? h('img', { src: imgUrl(key), alt: '', loading: 'lazy' }) : initial);
}

function ratingBits(rating, count) {
  if (!count) return h('span', { class: 'rate' }, h('small', {}, t('no_reviews')));
  return h('span', { class: 'rate' }, `★ ${rating.toFixed(1)} `, h('small', {}, `(${count})`));
}

function siteBar(nav) {
  return h('div', { class: 'site-bar' },
    h('div', { class: 'site-bar-in' },
      h('a', { class: 'brand', href: '#/', 'aria-label': BRAND }, logoMark(), BRAND),
      h('div', { class: 'site-tools' },
        langSwitch(),
        h('a', { class: 'acct-btn', href: '#/me', 'aria-label': t('nav_me'), 'aria-current': nav === 'me' ? 'page' : null }, icon('user')))));
}

function page({ nav, head, body }) {
  const navItem = (id, href, label, ic, cls = '') =>
    h('a', { href, class: cls, 'aria-current': nav === id ? 'page' : null },
      cls === 'post' ? h('span', { class: 'plus' }, icon(ic)) : icon(ic), h('span', {}, label));
  return h('div', { class: 'app' },
    siteBar(nav),
    head,
    h('main', {}, body),
    h('nav', { class: 'nav', 'aria-label': 'Main' },
      h('div', { class: 'nav-in' },
        navItem('home', '#/', t('nav_home'), 'home'),
        navItem('jobs', '#/jobs', t('nav_jobs'), 'list'),
        navItem('post', '#/post', t('nav_post'), 'plus', 'post'),
        navItem('me', '#/me', t('nav_me'), 'user'))));
}

function pageHead(title, backHref) {
  return h('header', { class: 'page-top' },
    backHref !== null ? h('button', { class: 'back', type: 'button', 'aria-label': t('back'), onclick: () => {
      if (backHref) location.hash = backHref; else history.length > 1 ? history.back() : (location.hash = '/');
    } }, icon('back')) : null,
    h('h1', {}, title));
}

const loader = () => h('div', { class: 'loader', role: 'status' }, t('loading'));

function errorBox(e, retry) {
  return h('div', { class: 'empty' }, h('p', {}, errMsg(e)),
    retry ? h('button', { class: 'btn ghost small', type: 'button', onclick: retry }, t('retry')) : null);
}

function requireSignin(next) {
  if (S.me.user) return false;
  session.set('next', next);
  location.hash = '/signin';
  return true;
}

/* ---------- list cards ---------- */

function workerCard(w) {
  const idx = Math.max(0, S.config.trades.indexOf(w.trade)) % 5;
  return h('a', { class: 'wcard', href: `#/w/${w.id}` },
    h('div', { class: 'cover', 'data-c': w.cover ? null : idx },
      w.cover ? h('img', { src: imgUrl(w.cover), alt: '', loading: 'lazy' }) : tradeIcon(w.trade)),
    h('div', { class: 'wmeta' },
      avatar(w.name, w.avatar_key),
      h('div', { class: 'who' },
        h('strong', { dir: 'auto' }, w.name),
        h('span', { class: 'where' }, `${tr('trades', w.trade)} · ${tr('cities', w.city)}`)),
      ratingBits(w.rating, w.review_count)));
}

function jobCard(j, showStatus = false) {
  return h('a', { class: 'jcard' + (j.urgent ? ' urgent' : ''), href: `#/j/${j.id}` },
    h('div', { class: 'row' },
      j.urgent ? h('span', { class: 'tag urgent' }, t('urgent')) : null,
      showStatus ? h('span', { class: 'tag ' + (j.status === 'open' ? 'open' : 'closed') }, j.status === 'open' ? t('job_open') : t('job_closed')) : null,
      h('span', {}, ago(j.created_at))),
    h('h3', { dir: 'auto' }, j.title),
    h('div', { class: 'row' },
      h('span', { class: 'with-icon' }, tradeIcon(j.trade), tr('trades', j.trade)),
      h('span', {}, tr('cities', j.city)),
      j.budget ? h('span', {}, t('budget'), ': ', h('b', {}, money(j.budget))) : null,
      h('span', {}, offersLabel(j.offers_count))),
    j.image_key ? h('img', { class: 'thumb', src: imgUrl(j.image_key), alt: '', loading: 'lazy' }) : null);
}

// A paged list with a "show more" button. `fetchPage(n)` returns { items, hasMore }.
function pagedList(fetchPage, renderItem, emptyNode) {
  const list = h('div', { class: 'list' });
  const more = h('button', { class: 'btn ghost', type: 'button' }, t('load_more'));
  const wrap = h('div', {}, list);
  let pageNo = 0;
  async function load() {
    more.disabled = true;
    try {
      const { items, hasMore } = await fetchPage(pageNo);
      if (pageNo === 0 && !items.length) { wrap.replaceChildren(emptyNode); return; }
      append(list, items.map(renderItem));
      pageNo += 1;
      more.disabled = false;
      more.remove();
      if (hasMore) wrap.append(h('div', { class: 'more-wrap' }, more));
    } catch (e) {
      wrap.replaceChildren(errorBox(e, () => { wrap.replaceChildren(list, loader()); load(); }));
    }
  }
  more.addEventListener('click', load);
  load();
  return wrap;
}

/* ---------- views ---------- */

async function homeView() {
  const f = S.filters;
  const open = S.tradesOpen || (f.trade && S.config.trades.indexOf(f.trade) >= 8);
  const trades = open ? S.config.trades : S.config.trades.slice(0, 8);

  const head = h('header', { class: 'top' },
    h('div', { class: 'hero' }, h('h1', {}, t('hero')), h('p', {}, t('hero_sub')),
      S.me.user ? null : h('div', { class: 'hero-cta' },
        h('a', { class: 'cta-tile', href: '#/join/worker' }, watermark('worker'), h('span', {}, t('join_worker'))),
        h('a', { class: 'cta-tile', href: '#/join/client' }, watermark('client'), h('span', {}, t('join_client'))))),
    h('label', { class: 'city-pick' }, h('span', { class: 'sr' }, t('f_city')),
      select(cityOptions(true), f.city, (v) => { f.city = v; store.set('city', v); S.jobFilters.city = v; S.scrollToList = true; go(); })));

  const tiles = h('div', { class: 'tiles' },
    trades.map((k, i) => h('button', {
      class: `tile c${i % 5}`, type: 'button', 'aria-pressed': String(f.trade === k),
      onclick: () => { f.trade = f.trade === k ? '' : k; S.scrollToList = true; go(); },
    }, tradeIcon(k), h('span', { class: 'lb' }, tr('trades', k)))),
    h('button', { class: 'tile more', type: 'button', onclick: () => { S.tradesOpen = !open; go(); } },
      h('span', { class: 'em' }, open ? '−' : '+'), h('span', { class: 'lb' }, open ? t('show_less') : t('show_more'))));

  const params = () => new URLSearchParams({ ...(f.trade ? { trade: f.trade } : {}), ...(f.city ? { city: f.city } : {}) });
  const list = pagedList(
    (n) => api('GET', `/workers?${params()}&page=${n}`),
    workerCard,
    h('div', { class: 'empty' }, h('p', {}, t('empty_workers')),
      h('a', { class: 'btn primary small', href: '#/profile' }, t('offer_work'))));

  const heading = h('div', { class: 'section-head', id: 'list' },
    h('h2', {}, t('workers')),
    h('span', { class: 'sub' }, [f.trade ? tr('trades', f.trade) : t('all_trades'), f.city ? tr('cities', f.city) : null].filter(Boolean).join(' · ')));

  return page({ nav: 'home', head, body: [tiles, heading, list] });
}

async function jobsView() {
  const f = S.jobFilters;
  const head = pageHead(t('jobs'), null);
  const filters = h('div', { class: 'card form' },
    field(t('f_trade'), select(tradeOptions(true), f.trade, (v) => { f.trade = v; go(); })),
    field(t('f_city'), select(cityOptions(true), f.city, (v) => { f.city = v; store.set('city', v); S.filters.city = v; go(); })));
  const params = () => new URLSearchParams({ ...(f.trade ? { trade: f.trade } : {}), ...(f.city ? { city: f.city } : {}) });
  const list = pagedList(
    (n) => api('GET', `/jobs?${params()}&page=${n}`),
    (j) => jobCard(j),
    h('div', { class: 'empty' }, h('p', {}, t('empty_jobs')),
      h('a', { class: 'btn primary small', href: '#/post' }, t('post_title'))));
  return page({ nav: 'jobs', head, body: [filters, h('div', { class: 'section-head' }, h('h2', {}, t('jobs'))), list] });
}

function openLightbox(item) {
  const close = () => box.remove();
  const box = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', onclick: (e) => { if (e.target === box) close(); } },
    h('button', { class: 'back x', type: 'button', 'aria-label': t('close'), onclick: close }, icon('x')),
    h('div', {}, h('img', { src: imgUrl(item.image_key), alt: item.caption || '' }), item.caption ? h('p', {}, item.caption) : null));
  document.body.append(box);
}

function waLink(number) {
  const digits = String(number).replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(t('wa_hello'))}`;
}

async function reportFlow(type, id) {
  if (requireSignin(location.hash.slice(1))) return;
  const reason = window.prompt(t('report_ask'));
  if (!reason || reason.trim().length < 3) return;
  try { await api('POST', '/report', { type, id, reason: reason.trim() }); toast(t('report_sent')); } catch (e) { toast(errMsg(e), true); }
}

async function workerView(id) {
  let data;
  try { data = await api('GET', `/workers/${id}`); } catch (e) {
    return page({ nav: 'home', head: pageHead('', '/'), body: errorBox(e, go) });
  }
  const { worker: w, portfolio, reviews, mine, isSelf } = data;

  const contact = S.me.user
    ? h('a', { class: 'btn wa', href: waLink(w.whatsapp), target: '_blank', rel: 'noopener noreferrer' }, t('contact_wa'))
    : h('button', { class: 'btn primary', type: 'button', onclick: () => { requireSignin(`/w/${id}`); } }, t('signin_to_contact'));

  const header = h('div', {},
    h('div', { class: 'pro-head' }, avatar(w.name, w.avatar_key, true),
      h('div', {}, h('h2', {}, w.name), h('div', { class: 'where' }, `${tr('trades', w.trade)} · ${tr('cities', w.city)}`))),
    h('div', { class: 'facts' },
      w.verified ? h('span', { class: 'tag verified' }, '✓ ', t('verified')) : null,
      ratingBits(w.rating, w.review_count),
      w.years ? h('span', { class: 'rate' }, h('small', {}, w.years === 1 ? t('years_1') : t('years_exp', { n: w.years }))) : null),
    w.bio ? h('p', { class: 'bio', dir: 'auto' }, w.bio) : null,
    h('div', { class: 'actions' },
      isSelf ? h('a', { class: 'btn ghost', href: '#/profile' }, t('edit_profile')) : contact));

  const gallery = h('div', {},
    h('div', { class: 'section-head' }, h('h2', {}, t('portfolio'))),
    portfolio.length
      ? h('div', { class: 'grid3' }, portfolio.map((p) => h('button', { type: 'button', 'aria-label': p.caption || t('portfolio'), onclick: () => openLightbox(p) },
        h('img', { src: imgUrl(p.image_key), alt: p.caption || '', loading: 'lazy' }))))
      : h('div', { class: 'empty' }, t('no_photos')));

  const reviewList = h('div', {},
    h('div', { class: 'section-head' }, h('h2', {}, t('reviews'))),
    h('div', { class: 'list' }, reviews.length
      ? reviews.map((r) => h('div', { class: 'review' },
        h('div', { class: 'top-line' }, h('span', {}, r.name), h('span', { class: 'stars', 'aria-label': `${r.rating}/5` }, '★'.repeat(r.rating))),
        r.comment ? h('p', { dir: 'auto' }, r.comment) : null,
        h('span', { class: 'hint' }, ago(r.created_at))))
      : h('div', { class: 'empty' }, t('no_reviews'))));

  let rating = mine?.rating || 0;
  const stars = h('div', { class: 'rating-pick', role: 'group', 'aria-label': t('your_rating') });
  const paint = () => stars.replaceChildren(...[1, 2, 3, 4, 5].map((n) =>
    h('button', { type: 'button', 'aria-label': String(n), 'aria-pressed': String(n <= rating), onclick: () => { rating = n; paint(); } }, '★')));
  paint();
  const comment = h('textarea', { maxlength: '500' });
  comment.value = mine?.comment || '';
  const sendBtn = h('button', { class: 'btn primary', type: 'submit' }, t('send_review'));
  const reviewForm = isSelf ? null : S.me.user
    ? h('form', { class: 'card form', onsubmit: async (e) => {
      e.preventDefault();
      if (!rating) { toast(t('err_invalid_input'), true); return; }
      sendBtn.disabled = true;
      try { await api('POST', `/workers/${id}/reviews`, { rating, comment: comment.value }); toast(t('review_saved')); go(); } catch (err) { toast(errMsg(err), true); sendBtn.disabled = false; }
    } }, h('div', { class: 'field' }, h('span', { class: 'lab' }, t('your_rating')), stars), field(t('your_comment'), comment), sendBtn)
    : null;

  const body = [header, gallery, reviewList, reviewForm ? h('div', { class: 'section-head' }, h('h2', {}, t('send_review'))) : null, reviewForm,
    isSelf ? null : h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => reportFlow('worker', id) }, t('report')))];
  return page({ nav: 'home', head: pageHead(w.name, '/'), body });
}

async function jobView(id) {
  let data;
  try { data = await api('GET', `/jobs/${id}`); } catch (e) {
    return page({ nav: 'jobs', head: pageHead('', '/jobs'), body: errorBox(e, go) });
  }
  const { job: j, isOwner, offers, myOffer, canOffer, hasProfile } = data;

  const info = h('div', {},
    h('div', { class: 'row facts' },
      j.urgent ? h('span', { class: 'tag urgent' }, t('urgent')) : null,
      h('span', { class: 'tag ' + (j.status === 'open' ? 'open' : 'closed') }, j.status === 'open' ? t('job_open') : t('job_closed')),
      h('span', { class: 'hint' }, ago(j.created_at))),
    h('h2', { class: 'job-title', dir: 'auto' }, j.title),
    h('p', { class: 'where with-icon' }, tradeIcon(j.trade), `${tr('trades', j.trade)} · ${tr('cities', j.city)}`),
    j.budget ? h('p', {}, t('budget'), ': ', h('b', {}, money(j.budget))) : null,
    j.description ? h('p', { class: 'bio', dir: 'auto' }, j.description) : null,
    j.image_key ? h('img', { class: 'thumb', src: imgUrl(j.image_key), alt: '' }) : null);

  let offerArea;
  if (isOwner) {
    offerArea = h('div', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('offers')), h('span', { class: 'sub' }, offersLabel(offers.length))),
      h('div', { class: 'list' }, offers.length ? offers.map((o) => h('div', { class: 'offer' },
        h('div', { class: 'head' }, avatar(o.name, o.avatar_key),
          h('div', {}, h('a', { href: `#/w/${o.worker_id}` }, h('strong', {}, o.name)),
            h('div', { class: 'where hint' }, `${tr('trades', o.trade)} · ${tr('cities', o.city)}`)),
          h('span', { class: 'price' }, money(o.price))),
        o.message ? h('p', { dir: 'auto' }, o.message) : null,
        h('div', { class: 'row' }, o.verified ? h('span', { class: 'tag verified' }, '✓ ', t('verified')) : null, o.rating ? h('span', { class: 'rate' }, `★ ${o.rating.toFixed(1)}`) : null),
        h('a', { class: 'btn wa', href: waLink(o.whatsapp), target: '_blank', rel: 'noopener noreferrer' }, t('contact_wa'))))
        : h('div', { class: 'empty' }, t('no_offers'))),
      j.status === 'open'
        ? h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
          try { await api('POST', `/jobs/${id}/close`); go(); } catch (e) { toast(errMsg(e), true); }
        } }, t('close_job')))
        : null);
  } else if (j.status !== 'open') {
    offerArea = null;
  } else if (!S.me.user) {
    offerArea = h('div', { class: 'cta-band' }, h('p', {}, t('signin_to_offer')),
      h('button', { class: 'btn primary', type: 'button', onclick: () => requireSignin(`/j/${id}`) }, t('signin')));
  } else if (!hasProfile) {
    offerArea = h('div', { class: 'cta-band' }, h('p', {}, t('offer_need_profile')),
      h('a', { class: 'btn primary', href: '#/profile' }, t('create_profile')));
  } else if (canOffer) {
    const price = h('input', { type: 'number', inputmode: 'numeric', min: '1', max: '10000000', required: true });
    const msg = h('textarea', { maxlength: '500' });
    if (myOffer) { price.value = myOffer.price; msg.value = myOffer.message; }
    const btn = h('button', { class: 'btn primary', type: 'submit' }, myOffer ? t('update_offer') : t('send_offer'));
    offerArea = h('div', {},
      h('div', { class: 'section-head' }, h('h2', {}, myOffer ? t('your_offer') : t('send_offer'))),
      h('form', { class: 'card form', onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        try { await api('POST', `/jobs/${id}/offers`, { price: Number(price.value), message: msg.value }); toast(t('offer_sent')); go(); } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
      } }, field(t('f_price'), price), field(t('f_message'), msg), btn));
  }

  const body = [info, offerArea,
    isOwner ? null : h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => reportFlow('job', id) }, t('report')))];
  return page({ nav: 'jobs', head: pageHead(t('jobs'), '/jobs'), body });
}

async function postView() {
  if (requireSignin('/post')) return null;
  let trade = S.filters.trade || S.config.trades[0];
  let city = S.filters.city || S.config.cities[0];
  let imageKey = null;
  const title = h('input', { type: 'text', maxlength: '100', required: true, placeholder: t('f_title_ph') });
  const desc = h('textarea', { maxlength: '1500', placeholder: t('f_desc_ph') });
  const budget = h('input', { type: 'number', inputmode: 'numeric', min: '1', max: '10000000' });
  const urgent = h('input', { type: 'checkbox' });
  const preview = h('div', { class: 'photo-pick' });
  const photoBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
    const file = await pickImage();
    if (!file) return;
    photoBtn.disabled = true;
    try {
      imageKey = await uploadPhoto(file);
      preview.replaceChildren(h('img', { src: imgUrl(imageKey), alt: '' }), photoBtn);
      photoBtn.textContent = t('f_photo_change');
    } catch (e) { toast(errMsg(e), true); }
    photoBtn.disabled = false;
  } }, t('f_photo'));
  preview.append(photoBtn);
  const btn = h('button', { class: 'btn primary', type: 'submit' }, t('publish'));
  const form = h('form', { class: 'card form', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      const out = await api('POST', '/jobs', {
        trade, city, title: title.value, description: desc.value,
        budget: budget.value ? Number(budget.value) : null, urgent: urgent.checked, image_key: imageKey,
      });
      toast(t('job_posted'));
      location.hash = `/j/${out.id}`;
    } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
  } },
  field(t('f_trade'), select(tradeOptions(false), trade, (v) => { trade = v; })),
  field(t('f_city'), select(cityOptions(false), city, (v) => { city = v; })),
  field(t('f_title'), title),
  field(t('f_desc'), desc),
  field(t('f_budget'), budget),
  h('label', { class: 'check' }, urgent, h('span', {}, t('f_urgent'))),
  h('div', { class: 'field' }, preview),
  btn);
  return page({ nav: 'post', head: pageHead(t('post_title'), null), body: [h('p', { class: 'hint lead' }, t('post_sub')), form] });
}

function afterSignin() {
  return loadMe().then(async () => {
    const pending = session.get('pendingProfile');
    session.del('pendingProfile');
    if (pending) {
      try { S.me = await api('PUT', '/profile', JSON.parse(pending)); toast(t('profile_created')); } catch (e) { toast(errMsg(e), true); }
    }
    const next = session.get('next') || '/me';
    session.del('next');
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
        try { await api('POST', '/auth/google', { credential: resp.credential }); await afterSignin(); } catch (e) { toast(errMsg(e), true); }
      },
    });
    window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', width: Math.min(340, box.clientWidth || 300), locale: S.lang });
  } catch { box.remove(); }
}

function accountPanel(signup) {
  let tab = 'email';
  const holder = h('div', { class: 'card form' });
  const googleBox = h('div', { class: 'google-box' });

  const submitWith = async (fn, btn) => {
    btn.disabled = true;
    try { await fn(); await afterSignin(); } catch (e) { toast(errMsg(e), true); btn.disabled = false; }
  };

  function emailForm() {
    const name = h('input', { type: 'text', autocomplete: 'name', maxlength: '60', required: true });
    const email = h('input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email' });
    const pw = h('input', { type: 'password', autocomplete: signup ? 'new-password' : 'current-password', required: true, minlength: signup ? '8' : null });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, signup ? t('signup') : t('signin'));
    return h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      submitWith(() => api('POST', signup ? '/auth/register' : '/auth/login',
        signup ? { name: name.value, email: email.value, password: pw.value } : { email: email.value, password: pw.value }), btn);
    } },
    signup ? field(t('name'), name) : null,
    field(t('email'), email),
    field(t('password'), pw, signup ? t('pw_hint') : null),
    btn,
    signup
      ? h('a', { class: 'btn text', href: '#/signin' }, t('have_account'))
      : h('a', { class: 'btn text', href: '#/join' }, t('no_account') + ' ' + t('signup')));
  }

  function phoneForm() {
    const phone = h('input', { type: 'tel', autocomplete: 'tel', required: true, inputmode: 'tel', placeholder: t('phone_ph') });
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', pattern: '[0-9]{6}' });
    const name = h('input', { type: 'text', maxlength: '60', autocomplete: 'name' });
    const codeField = field(t('code'), code);
    const nameField = field(t('name'), name);
    codeField.hidden = true;
    nameField.hidden = true;
    const btn = h('button', { class: 'btn primary', type: 'submit' }, t('send_code'));
    let sent = false;
    return h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      try {
        if (!sent) {
          const out = await api('POST', '/auth/phone/start', { phone: phone.value });
          sent = true;
          codeField.hidden = false;
          btn.textContent = t('verify');
          toast(t('code_sent'));
          if (out.dev_code) code.value = out.dev_code;
          code.focus();
          btn.disabled = false;
          return;
        }
        const out = await api('POST', '/auth/phone/verify', { phone: phone.value, code: code.value, name: name.value });
        if (out.needs_name) {
          nameField.hidden = false;
          name.focus();
          toast(t('new_account_name'));
          btn.disabled = false;
          return;
        }
        await afterSignin();
      } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
    } }, field(t('phone'), phone), codeField, nameField, btn);
  }

  function draw() {
    const tabs = [['email', t('tab_email')]];
    if (S.config.phone) tabs.push(['phone', t('tab_phone')]);
    const nodes = [];
    if (tabs.length > 1) {
      nodes.push(h('div', { class: 'seg', role: 'group' }, tabs.map(([k, label]) => h('button', {
        type: 'button', 'aria-pressed': String(tab === k), onclick: () => { tab = k; draw(); },
      }, label))));
    }
    nodes.push(tab === 'email' ? emailForm() : phoneForm());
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

async function signinView() {
  if (S.me.user) { location.hash = '/me'; return null; }
  session.del('pendingProfile');
  return page({ nav: 'me', head: pageHead(t('signin'), null), body: [accountPanel(false)] });
}

function joinCard(href, kind, visual, title, sub) {
  return h('a', { class: 'join-card', href },
    watermark(kind, 'meet'),
    visual,
    h('span', { class: 'jc-tx' }, h('strong', {}, title), h('span', {}, sub)),
    h('span', { class: 'jc-go flip' }, icon('chevron')));
}

async function joinView() {
  if (S.me.user) { location.hash = '/me'; return null; }
  session.del('pendingProfile');
  const body = [
    h('p', { class: 'hint lead' }, t('join_sub')),
    joinCard('#/join/worker', 'worker', tradeIcon('other'), t('join_worker'), t('join_worker_sub')),
    joinCard('#/join/client', 'client', h('span', { class: 'ico' }, icon('search')), t('join_client'), t('join_client_sub')),
    h('a', { class: 'btn text', href: '#/signin' }, t('have_account')),
  ];
  return page({ nav: 'me', head: pageHead(t('join_title'), null), body });
}

async function joinClientView() {
  if (S.me.user) { location.hash = '/post'; return null; }
  session.del('pendingProfile');
  session.set('next', '/post');
  return page({ nav: 'me', head: pageHead(t('join_client'), '/join'), body: [
    h('p', { class: 'hint lead' }, t('join_client_sub')),
    accountPanel(true),
  ] });
}

async function joinWorkerView() {
  if (S.me.user) { location.hash = '/profile'; return null; }
  const work = { trade: S.filters.trade || S.config.trades[0], city: S.filters.city || S.config.cities[0], years: '0', whatsapp: '' };
  const slot = h('div', { class: 'stack' });
  const steps = (n) => h('div', { class: 'steps' },
    h('div', { class: 'bars', 'aria-hidden': 'true' }, h('i', { class: 'on' }), h('i', { class: n === 2 ? 'on' : '' })),
    h('span', {}, t('step_of', { a: n, b: 2 }), ' · ', n === 1 ? t('step_work') : t('step_account')));

  function stepWork() {
    const years = h('input', { type: 'number', inputmode: 'numeric', min: '0', max: '60', value: work.years });
    const wa = h('input', { type: 'tel', inputmode: 'tel', required: true, autocomplete: 'tel', placeholder: t('phone_ph'), value: work.whatsapp });
    slot.replaceChildren(steps(1), h('form', { class: 'card form', onsubmit: (e) => {
      e.preventDefault();
      work.years = years.value || '0';
      work.whatsapp = wa.value;
      stepAccount();
    } },
    field(t('f_trade'), select(tradeOptions(false), work.trade, (v) => { work.trade = v; })),
    field(t('f_city'), select(cityOptions(false), work.city, (v) => { work.city = v; })),
    field(t('f_years'), years),
    field(t('f_wa'), wa),
    h('button', { class: 'btn primary', type: 'submit' }, t('cont'))),
    h('a', { class: 'btn text', href: '#/signin' }, t('have_account')));
  }

  function stepAccount() {
    session.set('pendingProfile', JSON.stringify({
      trade: work.trade, city: work.city, years: Number(work.years || 0), whatsapp: work.whatsapp, bio: '', avatar_key: null,
    }));
    session.set('next', '/profile');
    slot.replaceChildren(steps(2),
      h('button', { class: 'btn text back-link', type: 'button', onclick: stepWork }, t('back')),
      accountPanel(true));
    window.scrollTo(0, 0);
  }

  stepWork();
  return page({ nav: 'me', head: pageHead(t('join_worker'), '/join'), body: [h('p', { class: 'hint lead' }, t('join_worker_sub')), slot] });
}


async function meView() {
  if (requireSignin('/me')) return null;
  const { user, profile } = S.me;
  let jobs; let offers;
  try { [jobs, offers] = await Promise.all([api('GET', '/my/jobs'), api('GET', '/my/offers')]); } catch (e) {
    return page({ nav: 'me', head: pageHead(user.name, null), body: errorBox(e, go) });
  }

  const workerBlock = profile
    ? h('div', {}, h('a', { class: 'link-row', href: `#/w/${user.id}` }, h('div', {}, h('div', { class: 't' }, t('view_page')), h('div', { class: 's' }, `${tr('trades', profile.trade)} · ${tr('cities', profile.city)}`))),
      h('a', { class: 'link-row', href: '#/profile' }, h('div', { class: 't' }, t('edit_profile'))))
    : h('div', { class: 'cta-band' }, h('h3', {}, t('offer_work')), h('p', {}, t('offer_work_sub')), h('a', { class: 'btn primary', href: '#/profile' }, t('create_profile')));

  const body = [
    h('div', { class: 'section-head' }, h('h2', {}, t('hello', { name: user.name }))),
    workerBlock,
    h('div', { class: 'section-head' }, h('h2', {}, t('my_jobs'))),
    jobs.items.length ? h('div', { class: 'list' }, jobs.items.map((j) => jobCard(j, true))) : h('div', { class: 'empty' }, t('none_yet')),
    h('div', { class: 'section-head' }, h('h2', {}, t('my_offers'))),
    offers.items.length
      ? h('div', {}, offers.items.map((o) => h('a', { class: 'link-row', href: `#/j/${o.job_id}` },
        h('div', {}, h('div', { class: 't' }, o.title), h('div', { class: 's' }, `${tr('trades', o.trade)} · ${tr('cities', o.city)}`)),
        h('b', {}, money(o.price)))))
      : h('div', { class: 'empty' }, t('none_yet')),
    h('div', { class: 'section-head' }, h('h2', {}, t('language'))),
    langSwitchLight(),
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
      try { await api('POST', '/auth/logout'); } catch { /* ignore */ }
      S.me = { user: null };
      location.hash = '/';
    } }, t('logout'))),
  ];
  return page({ nav: 'me', head: pageHead(user.name, null), body });
}

function langSwitchLight() {
  return h('div', { class: 'seg', role: 'group', 'aria-label': 'Language' },
    LANGS.map((l) => h('button', { type: 'button', lang: l.code, 'aria-pressed': String(S.lang === l.code), onclick: () => setLang(l.code) }, l.name)));
}

async function profileView() {
  if (requireSignin('/profile')) return null;
  const existing = S.me.profile;
  const p = {
    trade: existing?.trade || S.filters.trade || S.config.trades[0],
    city: existing?.city || S.filters.city || S.config.cities[0],
    avatar: existing?.avatar_key || null,
  };
  const bio = h('textarea', { maxlength: '600', placeholder: t('f_bio_ph') });
  bio.value = existing?.bio || '';
  const years = h('input', { type: 'number', inputmode: 'numeric', min: '0', max: '60' });
  years.value = existing?.years ?? 0;
  const wa = h('input', { type: 'tel', inputmode: 'tel', required: true, placeholder: t('phone_ph'), autocomplete: 'tel' });
  wa.value = existing?.whatsapp || S.me.user.phone || '';

  const avatarBox = h('div', { class: 'photo-pick' });
  const avatarBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
    const file = await pickImage();
    if (!file) return;
    avatarBtn.disabled = true;
    try { p.avatar = await uploadPhoto(file, 600); drawAvatar(); } catch (e) { toast(errMsg(e), true); }
    avatarBtn.disabled = false;
  } }, t('f_avatar'));
  const drawAvatar = () => avatarBox.replaceChildren(avatar(S.me.user.name, p.avatar, true), avatarBtn);
  drawAvatar();

  const btn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));
  const form = h('form', { class: 'card form', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      S.me = { ...(await api('PUT', '/profile', {
        trade: p.trade, city: p.city, bio: bio.value, years: Number(years.value || 0), whatsapp: wa.value, avatar_key: p.avatar,
      })) };
      toast(t('saved'));
      go();
    } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
  } },
  h('div', { class: 'field' }, avatarBox),
  field(t('f_trade'), select(tradeOptions(false), p.trade, (v) => { p.trade = v; })),
  field(t('f_city'), select(cityOptions(false), p.city, (v) => { p.city = v; })),
  field(t('f_bio'), bio),
  field(t('f_years'), years),
  field(t('f_wa'), wa),
  btn);

  let gallery = null;
  if (existing) {
    const items = S.me.portfolio || [];
    const addBtn = h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
      const file = await pickImage();
      if (!file) return;
      addBtn.disabled = true;
      try {
        const key = await uploadPhoto(file);
        await api('POST', '/portfolio', { image_key: key, caption: '' });
        S.me = await api('GET', '/me');
        go();
      } catch (e) { toast(errMsg(e), true); addBtn.disabled = false; }
    } }, '+ ', t('add_photo'));
    gallery = h('div', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('portfolio'))),
      items.length ? h('div', { class: 'manage-photos' }, items.map((it) => h('figure', {},
        h('img', { src: imgUrl(it.image_key), alt: '', loading: 'lazy' }),
        h('button', { type: 'button', 'aria-label': t('delete'), onclick: async () => {
          if (!window.confirm(t('confirm_delete'))) return;
          try { await api('DELETE', `/portfolio/${it.id}`); S.me = await api('GET', '/me'); go(); } catch (e) { toast(errMsg(e), true); }
        } }, icon('x'))))) : h('div', { class: 'empty' }, t('no_photos')),
      h('div', { class: 'actions' }, addBtn));
  }
  return page({ nav: 'me', head: pageHead(t('profile_title'), '/me'), body: [form, gallery] });
}

/* ---------- router ---------- */

const ROUTES = [
  [/^\/$/, homeView],
  [/^\/jobs$/, jobsView],
  [/^\/w\/([\w-]+)$/, workerView],
  [/^\/j\/([\w-]+)$/, jobView],
  [/^\/post$/, postView],
  [/^\/signin$/, signinView],
  [/^\/join$/, joinView],
  [/^\/join\/worker$/, joinWorkerView],
  [/^\/join\/client$/, joinClientView],
  [/^\/me$/, meView],
  [/^\/profile$/, profileView],
];

async function go() {
  const ticket = ++S.nav;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  let view = homeView;
  let args = [];
  for (const [re, fn] of ROUTES) {
    const m = path.match(re);
    if (m) { view = fn; args = m.slice(1); break; }
  }
  document.title = BRAND;
  let node;
  try { node = await view(...args); } catch (e) {
    console.error(e);
    node = page({ nav: '', head: pageHead('', '/'), body: errorBox(e, go) });
  }
  if (ticket !== S.nav || !node) return;
  root.replaceChildren(node);
  if (S.scrollToList) {
    S.scrollToList = false;
    document.getElementById('list')?.scrollIntoView({ block: 'start' });
  } else {
    window.scrollTo(0, 0);
  }
}

function applyLang() {
  const l = LANGS.find((x) => x.code === S.lang);
  document.documentElement.lang = l.code;
  document.documentElement.dir = l.dir;
}

function setLang(code) {
  S.lang = code;
  store.set('lang', code);
  applyLang();
  go();
}

async function loadMe() { S.me = await api('GET', '/me'); }
async function loadConfig() { S.config = await api('GET', '/config'); }

async function boot() {
  applyLang();
  root.replaceChildren(loader());
  try {
    await Promise.all([loadConfig(), loadMe()]);
  } catch (e) {
    root.replaceChildren(h('div', { class: 'app' }, h('main', {}, errorBox(e, boot))));
    return;
  }
  window.addEventListener('hashchange', go);
  go();
}

boot();
