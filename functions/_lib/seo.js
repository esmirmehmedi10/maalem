// Pages that search engines and link previews (WhatsApp, Facebook) can read without running the app:
//   /maalem/<name>-<trade>-<city>-<id>   one maalem
//   /<trade>                             a trade across Morocco, e.g. /plombier
//   /<trade>/<city>                      a trade in a city, e.g. /plombier/casablanca
//   /sitemap.xml, /robots.txt
// Each page is the app's index.html with the right title, description, preview tags and a readable
// copy of the content inside #app. The app then starts as usual and draws the same page on top.
// Phone numbers are never written into these pages: contact still goes through the app.

import { TRADES, CITIES } from './constants.js';
import { dict } from '../../public/js/i18n.js';

const FR = dict.fr;
const AR = dict.ar;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PRO_PHOTOS = 30;
const FREE_PHOTOS = 3;

export const slugify = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

// Public trades and cities ("other" has no page of its own).
const PAGE_TRADES = TRADES.filter((k) => k !== 'other');
const PAGE_CITIES = CITIES.filter((k) => k !== 'other');
export const TRADE_SLUG = Object.fromEntries(PAGE_TRADES.map((k) => [k, slugify(FR.trades[k])]));
export const CITY_SLUG = Object.fromEntries(PAGE_CITIES.map((k) => [k, slugify(FR.cities[k])]));
const TRADE_BY_SLUG = Object.fromEntries(Object.entries(TRADE_SLUG).map(([k, v]) => [v, k]));
const CITY_BY_SLUG = Object.fromEntries(Object.entries(CITY_SLUG).map(([k, v]) => [v, k]));

export const tradePath = (trade, city) => (city && CITY_SLUG[city] ? `/${TRADE_SLUG[trade]}/${CITY_SLUG[city]}` : `/${TRADE_SLUG[trade]}`);
export const workerPath = (w) => {
  const name = slugify(w.name);
  const has = (part) => part && `-${name}-`.includes(`-${part}-`);
  const words = [name, has(TRADE_SLUG[w.trade]) ? '' : TRADE_SLUG[w.trade], has(CITY_SLUG[w.city]) ? '' : CITY_SLUG[w.city]].filter(Boolean).join('-');
  return `/maalem/${words ? words + '-' : ''}${w.id}`;
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const tradeFr = (k) => FR.trades[k] || k;
const cityFr = (k) => FR.cities[k] || k;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Same security headers as the static files (public/_headers).
const HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'public, max-age=300',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self'; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

const NOT_SUSPENDED = 'p.user_id NOT IN (SELECT user_id FROM suspensions)';
const LIST_SQL = `SELECT p.user_id AS id, u.name, p.trade, p.city, p.years, p.verified, p.avatar_key, p.updated_at,
    CASE WHEN COALESCE(s.pro_until, 0) > ? THEN 1 ELSE 0 END AS pro,
    (SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.worker_id = p.user_id) AS rating,
    (SELECT COUNT(*) FROM reviews r WHERE r.worker_id = p.user_id) AS review_count,
    (SELECT image_key FROM portfolio WHERE user_id = p.user_id ORDER BY created_at DESC LIMIT 1) AS cover,
    (SELECT COUNT(*) FROM portfolio WHERE user_id = p.user_id) AS photo_count
  FROM profiles p JOIN users u ON u.id = p.user_id LEFT JOIN subscriptions s ON s.user_id = p.user_id`;
const ORDER = 'ORDER BY pro DESC, p.verified DESC, review_count DESC, photo_count DESC, p.created_at DESC';
const now = () => Math.floor(Date.now() / 1000);

// The tables used here are created by the API on first use; a brand-new database may not have them yet.
async function safe(fn, fallback) {
  try { return await fn(); } catch (e) { console.error('seo', e?.message); return fallback; }
}

/* ---------- page pieces ---------- */

function shell(body) {
  return `<div class="app"><header class="site-bar"><div class="site-bar-in"><a class="brand" href="/"><svg class="brand-mark" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="6" fill="currentColor"/></svg><span class="brand-words"><span>Maalem</span><span class="other" lang="ar">معلّم</span></span></a></div></header><div class="wrap"><main id="main" class="seo">${body}</main></div></div>`;
}

const crumbs = (items) => `<nav class="seo-crumbs" aria-label="Fil d’Ariane">${items.map(([href, label]) => (href ? `<a href="${esc(href)}">${esc(label)}</a>` : `<span>${esc(label)}</span>`)).join(' › ')}</nav>`;

function workerItem(w) {
  const bits = [`${tradeFr(w.trade)} · ${cityFr(w.city)}`];
  if (w.review_count) bits.push(`${w.rating} ★ (${plural(w.review_count, 'avis', 'avis')})`);
  if (w.photo_count) bits.push(plural(Math.min(w.photo_count, w.pro ? PRO_PHOTOS : FREE_PHOTOS), 'photo', 'photos'));
  const img = w.cover || w.avatar_key;
  return `<li><a class="link-row" href="${esc(workerPath(w))}">${img ? `<img src="/api/img/${esc(img)}" alt="" width="56" height="56" loading="lazy">` : ''}<span><span class="t" dir="auto">${esc(w.name)}</span><span class="s">${esc(bits.join(' · '))}${w.verified ? ' · Vérifié' : ''}${w.pro ? ' · Pro' : ''}</span></span></a></li>`;
}

function linkList(title, links) {
  if (!links.length) return '';
  return `<section><h2>${esc(title)}</h2><ul class="seo-links">${links.map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join('')}</ul></section>`;
}

/* ---------- pages ---------- */

async function workerPage(c, id, origin) {
  const w = await safe(() => c.env.DB.prepare(`${LIST_SQL} WHERE p.user_id = ? AND ${NOT_SUSPENDED}`).bind(now(), id).first(), null);
  if (!w) return null;
  const full = await c.env.DB.prepare('SELECT bio FROM profiles WHERE user_id = ?').bind(id).first();
  const photos = (await c.env.DB.prepare('SELECT image_key, caption FROM portfolio WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .bind(id, w.pro ? PRO_PHOTOS : FREE_PHOTOS).all()).results;
  const reviews = (await c.env.DB.prepare(
    `SELECT r.rating, r.comment, r.created_at, u.name FROM reviews r JOIN users u ON u.id = r.user_id
      WHERE r.worker_id = ? ORDER BY r.created_at DESC LIMIT 20`).bind(id).all()).results;
  const path = workerPath(w);
  const trade = tradeFr(w.trade);
  const city = cityFr(w.city);
  const title = `${w.name}, ${trade.toLowerCase()} à ${city} · Maalem`;
  const facts = [
    w.review_count ? `${w.rating}/5 sur ${plural(w.review_count, 'avis', 'avis')}` : null,
    photos.length ? plural(photos.length, 'photo de travaux', 'photos de travaux') : null,
    w.years ? plural(w.years, 'an d’expérience', 'ans d’expérience') : null,
  ].filter(Boolean);
  const description = clip(`${w.name}, ${trade.toLowerCase()} à ${city}. ${facts.length ? facts.join(', ') + '. ' : ''}${full?.bio ? full.bio + ' ' : ''}Contact direct sur WhatsApp avec Maalem.`, 158);
  const image = photos[0]?.image_key || w.avatar_key;
  const alt = `Travaux de ${w.name}, ${trade.toLowerCase()} à ${city}`;
  const pageUrl = origin + path;

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: w.name,
    description: full?.bio || `${trade} à ${city}`,
    url: pageUrl,
    address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'MA' },
    ...(image ? { image: `${origin}/api/img/${image}` } : {}),
    ...(w.review_count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: w.rating, reviewCount: w.review_count, bestRating: 5, worstRating: 1 } } : {}),
  };

  const body = `${crumbs([['/', 'Maalem'], [tradePath(w.trade), trade], [tradePath(w.trade, w.city), city], [null, w.name]])}
<div class="page-top"><h1 dir="auto">${esc(w.name)}</h1></div>
<p class="lead">${esc(trade)} à ${esc(city)} · <span lang="ar" dir="rtl">${esc(AR.trades[w.trade] || '')} في ${esc(AR.cities[w.city] || '')}</span></p>
<p>${[w.verified ? 'Vérifié par Maalem (pièce d’identité et téléphone)' : null, w.pro ? 'Maalem Pro' : null, ...facts].filter(Boolean).map(esc).join(' · ')}</p>
${full?.bio ? `<p class="bio" dir="auto">${esc(full.bio)}</p>` : ''}
<p><a class="btn primary" href="/#/w/${esc(w.id)}">Contacter ${esc(w.name)} sur WhatsApp</a></p>
${photos.length ? `<section><h2>Travaux</h2><div class="grid3">${photos.map((p) => `<img src="/api/img/${esc(p.image_key)}" alt="${esc(p.caption || alt)}" loading="lazy">`).join('')}</div></section>` : ''}
<section><h2>Avis des clients</h2>${reviews.length
    ? `<ul class="seo-reviews">${reviews.map((r) => `<li><strong dir="auto">${esc(r.name)}</strong> · ${r.rating}/5${r.comment ? `<p dir="auto">${esc(r.comment)}</p>` : ''}</li>`).join('')}</ul>`
    : '<p>Pas encore d’avis.</p>'}</section>
${linkList(`Autres maalems à ${city}`, [[tradePath(w.trade, w.city), `${trade} à ${city}`]])}`;
  return { title, description, canonical: pageUrl, image: image ? `${origin}/api/img/${image}` : null, imageAlt: alt, type: 'profile', ld, body, index: true };
}

async function tradePage(c, trade, city, origin) {
  const tradeName = tradeFr(trade);
  const cityName = city ? cityFr(city) : null;
  const where = [NOT_SUSPENDED, 'p.trade = ?'];
  const args = [now(), trade];
  if (city) { where.push('p.city = ?'); args.push(city); }
  const workers = await safe(async () => (await c.env.DB.prepare(`${LIST_SQL} WHERE ${where.join(' AND ')} ${ORDER} LIMIT 60`).bind(...args).all()).results, []);
  // Neighbouring pages that have someone in them.
  const cityCounts = await safe(async () => (await c.env.DB.prepare(
    `SELECT p.city, COUNT(*) AS n FROM profiles p WHERE p.trade = ? AND ${NOT_SUSPENDED} GROUP BY p.city ORDER BY n DESC`).bind(trade).all()).results, []);
  const tradeCounts = city ? await safe(async () => (await c.env.DB.prepare(
    `SELECT p.trade, COUNT(*) AS n FROM profiles p WHERE p.city = ? AND ${NOT_SUSPENDED} GROUP BY p.trade ORDER BY n DESC`).bind(city).all()).results, []) : [];

  const where2 = city ? `à ${cityName}` : 'au Maroc';
  const whereAr = city ? `في ${AR.cities[city] || ''}` : 'في المغرب';
  const h1 = `${tradeName} ${where2}`;
  const count = workers.length;
  const title = `${h1} : ${count ? plural(count, 'maalem', 'maalems') + ' avec photos et avis' : 'trouvez un maalem'} · Maalem`;
  const description = clip(count
    ? `${h1} : ${plural(count, 'maalem', 'maalems')} sur Maalem, avec photos de travaux et avis des clients. Contact direct sur WhatsApp, gratuit pour les clients.`
    : `${h1} : publiez votre demande gratuitement sur Maalem et recevez les offres des maalems de votre ville.`, 158);
  const postHref = `/#/post?trade=${trade}${city ? `&city=${city}` : ''}`;
  const body = `${crumbs(city ? [['/', 'Maalem'], [tradePath(trade), tradeName], [null, cityName]] : [['/', 'Maalem'], [null, tradeName]])}
<div class="page-top"><h1>${esc(h1)}</h1></div>
<p class="lead"><span lang="ar" dir="rtl">${esc(AR.trades[trade] || '')} ${esc(whereAr)}</span></p>
<p>${count
    ? `${esc(plural(count, 'maalem', 'maalems'))} ${esc(where2)}. Regardez leurs photos et les avis des clients, puis écrivez-leur sur WhatsApp. C’est gratuit pour les clients.`
    : `Pas encore de maalem dans ce métier ${esc(where2)} sur Maalem. Publiez votre demande : les maalems de votre ville vous répondent.`}</p>
<p><a class="btn primary" href="${esc(postHref)}">Publier une demande gratuite</a></p>
${count ? `<ul class="seo-list">${workers.map(workerItem).join('')}</ul>` : ''}
${linkList(`${tradeName} dans d’autres villes`, cityCounts.filter((x) => x.city !== city && CITY_SLUG[x.city]).map((x) => [tradePath(trade, x.city), `${tradeName} à ${cityFr(x.city)} (${x.n})`]))}
${city ? linkList(`Autres métiers à ${cityName}`, tradeCounts.filter((x) => x.trade !== trade && TRADE_SLUG[x.trade]).map((x) => [tradePath(x.trade, city), `${tradeFr(x.trade)} à ${cityName} (${x.n})`])) : ''}`;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: h1,
    itemListElement: workers.slice(0, 30).map((w, i) => ({ '@type': 'ListItem', position: i + 1, url: origin + workerPath(w), name: w.name })),
  };
  return { title, description, canonical: origin + tradePath(trade, city), image: null, imageAlt: null, type: 'website', ld, body, index: count > 0 };
}

/* ---------- writing the page ---------- */

async function render(c, origin, p) {
  const shellRes = await c.env.ASSETS.fetch(new Request(origin + '/'));
  const image = p.image || `${origin}/og.png`;
  const head = [
    `<link rel="canonical" href="${esc(p.canonical)}">`,
    p.index ? '' : '<meta name="robots" content="noindex, follow">',
    `<meta property="og:site_name" content="Maalem">`,
    `<meta property="og:type" content="${p.type}">`,
    `<meta property="og:locale" content="fr_MA">`,
    `<meta property="og:title" content="${esc(p.title)}">`,
    `<meta property="og:description" content="${esc(p.description)}">`,
    `<meta property="og:url" content="${esc(p.canonical)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    p.imageAlt ? `<meta property="og:image:alt" content="${esc(p.imageAlt)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">${JSON.stringify(p.ld).replace(/</g, '\\u003c')}</script>`,
  ].join('\n  ');
  const res = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(p.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', p.description); } })
    .on('head', { element(el) { el.append(head, { html: true }); } })
    .on('#app', { element(el) { el.setInnerContent(shell(p.body), { html: true }); } })
    .on('noscript', { element(el) { el.remove(); } }) // the page is readable without JavaScript
    .transform(shellRes);
  return new Response(res.body, { status: 200, headers: HTML_HEADERS });
}

async function sitemap(c, origin) {
  const urls = [[`${origin}/`, null]];
  const workers = await safe(async () => (await c.env.DB.prepare(
    `SELECT p.user_id AS id, u.name, p.trade, p.city, p.updated_at FROM profiles p JOIN users u ON u.id = p.user_id WHERE ${NOT_SUSPENDED}`).all()).results, []);
  const pairs = new Map();
  const trades = new Set();
  for (const w of workers) {
    urls.push([origin + workerPath(w), w.updated_at]);
    if (!TRADE_SLUG[w.trade]) continue;
    trades.add(w.trade);
    if (CITY_SLUG[w.city]) pairs.set(`${w.trade}|${w.city}`, Math.max(pairs.get(`${w.trade}|${w.city}`) || 0, w.updated_at || 0));
  }
  for (const t of trades) urls.push([origin + tradePath(t), null]);
  for (const [k, at] of pairs) { const [t, ci] = k.split('|'); urls.push([origin + tradePath(t, ci), at]); }
  const day = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, at]) => `  <url><loc>${esc(u)}</loc>${at ? `<lastmod>${day(at)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

const robots = (origin) => new Response(
  `User-agent: *\nAllow: /\nAllow: /api/img/\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
  { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });

const notFound = () => new Response('Page introuvable', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

// Returns a Response for the pages above, or null to let the static files answer.
export async function seoResponse(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  const origin = url.origin;
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  const c = { env };
  if (path === '/robots.txt') return robots(origin);
  if (path === '/sitemap.xml') return sitemap(c, origin);

  const m = path.match(new RegExp(`^/maalem/(?:[a-z0-9-]*-)?(${UUID})$`));
  if (m) {
    const p = await workerPage(c, m[1], origin);
    if (!p) return notFound();
    // One address per maalem: a changed name or an old link moves to the current one.
    if (new URL(p.canonical).pathname !== url.pathname) return Response.redirect(p.canonical, 301);
    return render(c, origin, p);
  }
  const parts = path.split('/').filter(Boolean);
  const trade = TRADE_BY_SLUG[parts[0]];
  if (trade && parts.length <= 2) {
    const city = parts[1] ? CITY_BY_SLUG[parts[1]] : null;
    if (parts[1] && !city) return notFound();
    return render(c, origin, await tradePage(c, trade, city, origin));
  }
  return null;
}
