// Run with the dev server up:  node tests/api.test.mjs [baseUrl]
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:8788';
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`);
  if (!ok) failures++;
};

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body, headers = {}) {
    const isJson = body !== undefined && !(body instanceof Uint8Array);
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: {
        'X-Requested-With': 'maalem',
        ...(isJson ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isJson ? JSON.stringify(body) : body,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    let data = null;
    try { data = await res.json(); } catch { /* not json */ }
    return { status: res.status, data, res };
  }
}

const suffix = Date.now().toString(36);
const aliceWa = '06' + String(Date.now()).slice(-8);
const aliceIntl = '+212' + aliceWa.slice(1);
const alice = new Client(); // worker
const bob = new Client();   // client
const anon = new Client();

let r = await anon.req('GET', '/me');
check('anonymous /me', r.status === 200 && r.data.user === null);

r = await anon.req('POST', '/auth/register', { name: 'X', email: 'bad', password: 'short' });
check('register rejects bad input', r.status === 400, JSON.stringify(r.data));

// Sign-up sends a code (DEV_MODE returns it); the account exists only once the code is entered.
const signup = async (client, body) => {
  const first = await client.req('POST', '/auth/register', body);
  if (first.status !== 200 || !first.data.verify) return first;
  return client.req('POST', '/auth/register/verify', { id: body.id ?? body.email, code: first.data.dev_code });
};
r = await alice.req('POST', '/auth/register', { name: 'Hassan Plombier', email: `hassan${suffix}@test.ma`, password: 'correct horse 1' });
check('e-mail sign-up asks for a code', r.status === 200 && r.data.verify === 'email' && /^\d{6}$/.test(r.data.dev_code) && !alice.cookie, JSON.stringify(r.data));
const hassanCode = r.data.dev_code;
r = await anon.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'correct horse 1' });
check('no account before the code', r.status === 401);
r = await alice.req('POST', '/auth/register/verify', { id: `hassan${suffix}@test.ma`, code: hassanCode === '000000' ? '111111' : '000000' });
check('wrong code refused', r.status === 400 && r.data.error === 'otp_invalid');
r = await alice.req('POST', '/auth/register/verify', { id: `hassan${suffix}@test.ma`, code: hassanCode });
check('register worker', r.status === 200 && alice.cookie.startsWith('mid='), JSON.stringify(r.data));
r = await alice.req('POST', '/auth/register', { name: 'Dup', email: `hassan${suffix}@test.ma`, password: 'correct horse 1' });
check('duplicate email rejected', r.status === 409);

r = await signup(bob, { name: 'Salma', email: `salma${suffix}@test.ma`, password: 'another pass 22' });
check('register client', r.status === 200);

r = await anon.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'wrong password' });
check('wrong password -> 401', r.status === 401 && r.data.error === 'bad_credentials');
const again = new Client();
r = await again.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'correct horse 1' });
check('login works', r.status === 200 && again.cookie.startsWith('mid='));

// Phone number + password, for people without email
const phoneUser = new Client();
const carolPhone = '06' + String(Date.now()).slice(-8);
r = await phoneUser.req('POST', '/auth/register', { name: 'Brahim', id: carolPhone.replace(/(\d{2})(?=\d)/g, '$1 '), password: 'phone pass 123' });
check('phone sign-up asks for an SMS code', r.data.verify === 'sms', JSON.stringify(r.data));
r = await phoneUser.req('POST', '/auth/register/verify', { id: carolPhone, code: r.data.dev_code });
check('register with phone number', r.status === 200 && phoneUser.cookie.startsWith('mid='), JSON.stringify(r.data));
r = await phoneUser.req('GET', '/me');
check('phone account stored in +212 form', r.data.user?.phone === '+212' + carolPhone.slice(1) && !r.data.user.email, JSON.stringify(r.data));
r = await anon.req('POST', '/auth/register', { name: 'Dup', id: '+212' + carolPhone.slice(1), password: 'phone pass 123' });
check('duplicate phone rejected', r.status === 409 && r.data.error === 'phone_taken', JSON.stringify(r.data));
const phoneUser2 = new Client();
r = await phoneUser2.req('POST', '/auth/login', { id: carolPhone, password: 'phone pass 123' });
check('login with phone number', r.status === 200 && phoneUser2.cookie.startsWith('mid='), JSON.stringify(r.data));
r = await anon.req('POST', '/auth/login', { id: carolPhone, password: 'wrong password' });
check('phone login wrong password -> 401', r.status === 401);
r = await anon.req('POST', '/auth/login', { id: 'not a phone', password: 'x' });
check('login rejects bad identifier', r.status === 400);
r = await anon.req('GET', '/config');
check('config exposes support (null when unset)', 'support' in r.data);

// CSRF
const csrf = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { cookie: alice.cookie } });
check('POST without X-Requested-With blocked', csrf.status === 403);
const crossOrigin = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { cookie: alice.cookie, 'X-Requested-With': 'maalem', origin: 'https://evil.example' } });
check('POST from foreign Origin blocked', crossOrigin.status === 403);

// profile
r = await alice.req('PUT', '/profile', { trade: 'plumber', city: 'casablanca', bio: 'Plombier depuis 10 ans', years: 10, whatsapp: aliceWa });
check('create profile', r.status === 200 && r.data.profile?.whatsapp === aliceIntl, JSON.stringify(r.data));
r = await alice.req('PUT', '/profile', { trade: 'hacker', city: 'casablanca', whatsapp: '0612345678' });
check('unknown trade rejected', r.status === 400);

// upload
const jpg = readFileSync('/tmp/test.jpg');
r = await alice.req('PUT', '/upload', new Uint8Array(jpg), { 'Content-Type': 'image/jpeg' });
check('upload jpeg', r.status === 200 && /^u\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(r.data?.key || ''), JSON.stringify(r.data));
const key = r.data?.key;
r = await alice.req('PUT', '/upload', new Uint8Array(Buffer.from('<svg onload=alert(1)>'.repeat(30))), { 'Content-Type': 'image/jpeg' });
check('non-jpeg bytes rejected', r.status === 400);
r = await anon.req('PUT', '/upload', new Uint8Array(jpg), { 'Content-Type': 'image/jpeg' });
check('upload requires sign-in', r.status === 401);
const img = await fetch(`${BASE}/api/img/${key}`);
check('image is served', img.status === 200 && img.headers.get('content-type') === 'image/jpeg' && (await img.arrayBuffer()).byteLength === jpg.length);
const img404 = await fetch(`${BASE}/api/img/u/not-a-key.jpg`);
check('bad image key -> 404', img404.status === 404);

r = await alice.req('POST', '/portfolio', { image_key: key, caption: 'Salle de bain' });
check('add portfolio photo', r.status === 200, JSON.stringify(r.data));
r = await bob.req('POST', '/portfolio', { image_key: key });
check('client without profile cannot add portfolio', r.status === 403);
r = await bob.req('POST', '/jobs', { trade: 'plumber', city: 'rabat', title: 'Steal image', image_key: key });
check('cannot attach someone else\'s image', r.status === 400);

// workers list / detail
r = await anon.req('GET', '/workers?trade=plumber&city=casablanca');
check('list workers filtered', r.status === 200 && r.data.items.some((w) => w.cover === key), JSON.stringify(r.data).slice(0, 300));
r = await anon.req('GET', '/workers?trade=painter');
check('filter excludes others', r.status === 200 && r.data.items.every((w) => w.trade === 'painter'));
const wid = (await alice.req('GET', '/me')).data.user.id;
r = await anon.req('GET', `/workers/${wid}`);
check('worker detail hides whatsapp when signed out', r.status === 200 && r.data.worker.whatsapp === null);
r = await bob.req('GET', `/workers/${wid}`);
check('worker detail shows whatsapp when signed in', r.data.worker.whatsapp === aliceIntl);

// pages Google reads (server-rendered, no phone numbers)
const page = (path) => fetch(path.startsWith('http') ? path : BASE + path, { redirect: 'manual' });
let pg = await page(`/maalem/x-${wid}`);
const canon = pg.headers.get('location') || '';
check('maalem page: wrong slug redirects to the canonical one', pg.status === 301 && /\/maalem\/[a-z0-9-]+-plombier-casablanca-/.test(canon), canon);
pg = await page(canon);
let html = await pg.text();
check('maalem page renders title and preview tags', pg.status === 200 && /<title>[^<]*Plombier à Casablanca|<title>[^<]*plombier à Casablanca/i.test(html) && html.includes('property="og:image"') && html.includes('application/ld+json') && html.includes(`<link rel="canonical" href="${canon}">`), html.slice(0, 400));
check('maalem page shows no phone number', !html.includes(aliceWa) && !html.includes(aliceIntl.replace('+', '')) && !/0[67]\d{8}/.test(html.replace(/[0-9a-f-]{36}/g, '')));
check('maalem page has its text without JavaScript', html.includes('Plombier depuis 10 ans') && !html.includes('<noscript'));
pg = await page('/maalem/x-00000000-0000-0000-0000-000000000000');
check('unknown maalem page is 404', pg.status === 404);
pg = await page('/plombier/casablanca'); html = await pg.text();
check('trade and city page lists the maalem', pg.status === 200 && html.includes(`-${wid}"`) && !html.includes('noindex'));
pg = await page('/plombier/atlantis');
check('unknown city page is 404', pg.status === 404);
html = await (await page('/sitemap.xml')).text();
check('sitemap lists the maalem and the trade pages', html.includes(`-${wid}</loc>`) && html.includes('/plombier/casablanca</loc>') && html.includes('/plombier</loc>'));
html = await (await page('/robots.txt')).text();
check('robots.txt points to the sitemap and keeps the API out', html.includes('Sitemap: ') && html.includes('Disallow: /api/'));

// reviews
r = await bob.req('POST', `/workers/${wid}/reviews`, { rating: 5, comment: 'Très bien' });
check('review posted', r.status === 200);
r = await bob.req('POST', `/workers/${wid}/reviews`, { rating: 4, comment: 'Mis à jour' });
r = await bob.req('GET', `/workers/${wid}`);
check('review updated, not duplicated', r.data.reviews.length === 1 && r.data.worker.rating === 4 && r.data.worker.review_count === 1);
r = await alice.req('POST', `/workers/${wid}/reviews`, { rating: 5 });
check('cannot review yourself', r.status === 403);
r = await bob.req('POST', `/workers/${wid}/reviews`, { rating: 9 });
check('rating out of range rejected', r.status === 400);

// jobs and offers
r = await bob.req('POST', '/jobs', { trade: 'plumber', city: 'casablanca', title: 'Fuite sous évier', description: 'Urgent svp', budget: 300, urgent: true });
check('post job', r.status === 200 && r.data.id, JSON.stringify(r.data));
const jid = r.data.id;
r = await anon.req('POST', '/jobs', { trade: 'plumber', city: 'casablanca', title: 'Fuite sous évier' });
check('post job requires sign-in', r.status === 401);
r = await anon.req('GET', '/jobs?trade=plumber');
check('list jobs', r.status === 200 && r.data.items.some((j) => j.id === jid && j.urgent === 1));
r = await bob.req('POST', `/jobs/${jid}/offers`, { price: 100 });
check('owner cannot offer on own job', r.status === 403);
r = await alice.req('POST', `/jobs/${jid}/offers`, { price: 250 });
check('free maalem cannot answer requests', r.status === 403 && r.data.error === 'need_pro', JSON.stringify(r.data));
r = await alice.req('GET', '/billing');
check('billing shows code, prices and bonus', r.status === 200 && /^MLM-[A-Z0-9]{5}$/.test(r.data.code) && r.data.bonus === true && r.data.pro.active === false && r.data.prices.month === 49 && r.data.prices.year === 490, JSON.stringify(r.data));
const aliceCode = r.data.code;
r = await bob.req('GET', '/billing');
check('billing needs a maalem page', r.status === 403);
r = await alice.req('POST', '/billing/trial');
check('no free trial without paying', r.status === 404);
r = await alice.req('POST', '/billing/claim', { method: 'cash', plan: 'month' });
check('maalem says they paid a month', r.status === 200 && r.data.code === aliceCode);
r = await alice.req('POST', '/billing/claim', { method: 'cash', plan: 'week' });
check('unknown plan refused', r.status === 400);
r = await alice.req('GET', '/admin/claims');
check('non-admin cannot see claims', r.status === 403);
const admin = new Client();
r = await signup(admin, { name: 'Admin', id: '0600000099', password: 'admin pass 123' });
if (r.status === 409) r = await admin.req('POST', '/auth/login', { id: '0600000099', password: 'admin pass 123' });
r = await admin.req('GET', '/admin/claims');
check('admin sees pending claim with plan and bonus', r.status === 200 && r.data.claims.some((k) => k.code === aliceCode && k.plan === 'month' && k.bonus === true), JSON.stringify(r.data).slice(0, 300));
r = await admin.req('POST', '/admin/activate', { code: aliceCode, plan: 'month' });
const firstUntil = r.data.until;
check('first payment: 1 month + 1 month free', r.status === 200 && r.data.bonus === true && r.data.days === 60 && firstUntil > Date.now() / 1000 + 59 * 86400, JSON.stringify(r.data));
r = await alice.req('GET', '/billing');
check('bonus only once', r.data.bonus === false && r.data.pro.active === true);
r = await alice.req('GET', '/me');
check('me shows Pro', r.data.pro?.active === true);
r = await alice.req('POST', `/jobs/${jid}/offers`, { price: 250, message: 'Appelez-moi au 06 12 34 56 78' });
check('phone number in offer blocked', r.status === 400 && r.data.error === 'no_contact', JSON.stringify(r.data));
r = await alice.req('POST', `/jobs/${jid}/offers`, { price: 250, message: 'Je viens aujourd\'hui' });
check('worker sends offer', r.status === 200, JSON.stringify(r.data));
r = await alice.req('POST', `/jobs/${jid}/offers`, { price: 220, message: 'Prix final' });
r = await alice.req('GET', `/jobs/${jid}`);
check('worker sees only own offer', r.data.myOffer?.price === 220 && r.data.offers.length === 0 && r.data.job.offers_count === 1);
r = await bob.req('GET', '/me');
check('client sees 1 new offer', r.data.newOffers === 1, JSON.stringify(r.data.newOffers));
r = await bob.req('GET', '/my/jobs');
check('my jobs: new offer on the request', r.data.items.find((x) => x.id === jid)?.new_offers === 1);
r = await bob.req('GET', `/jobs/${jid}`);
check('opening the request shows which offers are new', r.data.seenAt === 0 && r.data.offers[0].created_at > r.data.seenAt);
r = await bob.req('GET', '/me');
check('new offers cleared once seen', r.data.newOffers === 0);
r = await bob.req('GET', `/jobs/${jid}`);
check('owner sees offers with contact', r.data.isOwner && r.data.offers.length === 1 && r.data.offers[0].whatsapp === aliceIntl && r.data.offers[0].price === 220, JSON.stringify(r.data));
r = await anon.req('GET', `/jobs/${jid}`);
check('anonymous sees no offers or contacts', r.data.offers.length === 0 && !JSON.stringify(r.data).includes('+2126'));
r = await alice.req('POST', `/jobs/${jid}/close`);
check('non-owner cannot close', r.status === 404);
r = await bob.req('POST', `/jobs/${jid}/close`);
check('owner closes job', r.status === 200);
r = await alice.req('POST', `/jobs/${jid}/offers`, { price: 100 });
check('no offers on closed job', r.status === 409);
r = await anon.req('GET', '/jobs');
check('closed job leaves the open list', !r.data.items.some((j) => j.id === jid));
r = await bob.req('GET', '/my/jobs');
check('my jobs lists closed job', r.data.items.some((j) => j.id === jid && j.status === 'closed'));
r = await alice.req('GET', '/my/offers');
check('my offers', r.data.items.length === 1);

// contact details stay out of free text
for (const [label, text] of [
  ['spaced number', 'Contact 0 6 1 2 3 4 5 6 7 8'], ['+212', 'whatsapp +212 612-345-678'], ['arabic digits', 'رقمي ٠٦١٢٣٤٥٦٧٨'],
  ['email', 'ecrivez a moi@gmail.com'], ['link', 'voir www.monsite.ma'], ['wa.me', 'wa.me/212612345678'], ['handle', 'insta @plombier.casa'],
]) {
  r = await bob.req('POST', '/jobs', { trade: 'plumber', city: 'casablanca', title: 'Fuite cuisine', description: text });
  check(`job text blocked: ${label}`, r.status === 400 && r.data.error === 'no_contact', JSON.stringify(r.data));
}
r = await bob.req('POST', '/jobs', { trade: 'plumber', city: 'casablanca', title: 'Fuite cuisine', description: 'Budget entre 2000-3000 DH, 2e étage, le 12/05' });
check('ordinary numbers allowed', r.status === 200, JSON.stringify(r.data));
r = await alice.req('PUT', '/profile', { trade: 'plumber', city: 'casablanca', bio: 'Appelez 0612345678', whatsapp: aliceWa });
check('number in bio blocked', r.status === 400 && r.data.error === 'no_contact');

// a second payment, for a year (ADMINS in .dev.vars)
r = await alice.req('POST', '/billing/claim', { method: 'bank', plan: 'year' });
check('maalem says they paid a year', r.status === 200);
r = await admin.req('GET', '/admin/claims');
check('admin sees yearly claim', r.data.claims.some((k) => k.code === aliceCode && k.plan === 'year' && k.bonus === false));
r = await admin.req('GET', `/admin/lookup?code=${aliceCode}`);
check('admin finds maalem by code', r.status === 200 && r.data.worker.whatsapp === aliceIntl);
const before = r.data.worker.pro_until;
r = await admin.req('POST', '/admin/activate', { code: aliceCode, plan: 'year' });
check('a year adds 365 days, no second bonus', r.status === 200 && r.data.bonus === false && r.data.until === before + 365 * 86400, JSON.stringify(r.data));
r = await admin.req('GET', '/admin/claims');
check('claims handled, amounts recorded', !r.data.claims.some((k) => k.code === aliceCode)
  && r.data.recent.some((y) => y.code === aliceCode && y.plan === 'year' && y.amount === 490)
  && r.data.recent.some((y) => y.code === aliceCode && y.plan === 'month' && y.amount === 49 && y.days === 60));
r = await anon.req('GET', '/workers?trade=plumber&city=casablanca');
check('Pro maalem listed first', r.data.items[0]?.pro === 1, JSON.stringify(r.data.items.slice(0, 2)));

// admin tools: overview, reports, verified badge, reset link, suspension
r = await anon.req('GET', '/admin/overview');
check('overview needs admin', r.status === 401 || r.status === 403);
r = await bob.req('POST', '/report', { type: 'worker', id: wid, reason: 'Numéro dans une photo' });
r = await admin.req('GET', '/admin/overview');
const rep1 = r.data.reports?.find((x) => x.target_id === wid);
check('overview: stats and open report', r.status === 200 && r.data.stats.pro >= 1 && r.data.stats.month >= 539 && rep1 && rep1.target?.name && Array.isArray(rep1.photos), JSON.stringify(r.data).slice(0, 300));
r = await admin.req('POST', `/admin/reports/${rep1.id}/dismiss`);
check('report dismissed', r.status === 200);
r = await admin.req('GET', '/admin/overview');
check('dismissed report leaves the list', !r.data.reports.some((x) => x.id === rep1.id));
r = await admin.req('GET', `/admin/lookup?q=${encodeURIComponent(aliceWa)}`);
check('find account by phone', r.status === 200 && r.data.user.id === wid && r.data.user.is_worker === 1, JSON.stringify(r.data).slice(0, 200));
r = await admin.req('GET', `/admin/lookup?q=salma${suffix}@test.ma`);
check('find client by e-mail', r.status === 200 && r.data.user.is_worker === 0);
r = await admin.req('POST', `/admin/users/${wid}/verify`, { verified: true });
r = await anon.req('GET', `/workers/${wid}`);
check('verified badge set by admin', r.data.worker.verified === 1);
r = await alice.req('POST', `/admin/users/${wid}/verify`, { verified: true });
check('non-admin cannot verify', r.status === 403);
r = await admin.req('POST', `/admin/users/${wid}/reset-link`);
check('reset link made', r.status === 200 && /#\/reset\/[\w-]{20,}$/.test(r.data.url), JSON.stringify(r.data));
const resetToken = r.data.url.split('/reset/')[1];
const resetter = new Client();
r = await resetter.req('POST', '/auth/reset', { token: resetToken, password: 'brand new pass 9' });
check('reset link sets a new password and signs in', r.status === 200 && resetter.cookie.startsWith('mid='));
r = await resetter.req('POST', '/auth/reset', { token: resetToken, password: 'another pass 99' });
check('reset link works only once', r.status === 400 && r.data.error === 'reset_expired');
r = await alice.req('GET', '/me');
check('reset signs out old sessions', r.data.user === null);
r = await alice.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'brand new pass 9' });
check('login with the new password', r.status === 200);
const bobJob = await bob.req('POST', '/jobs', { trade: 'plumber', city: 'casablanca', title: 'Chauffe-eau en panne', description: 'Ne chauffe plus' });
r = await bob.req('POST', '/report', { type: 'job', id: bobJob.data.id, reason: 'Faux' });
r = await admin.req('POST', `/admin/jobs/${bobJob.data.id}/remove`);
check('admin removes a request', r.status === 200);
r = await anon.req('GET', `/jobs/${bobJob.data.id}`);
check('removed request is gone', r.status === 404);
r = await admin.req('GET', '/admin/overview');
check('removing closes its reports', !r.data.reports.some((x) => x.target_id === bobJob.data.id));
r = await admin.req('POST', `/admin/users/${wid}/suspend`, {});
check('admin suspends an account', r.status === 200);
r = await alice.req('GET', '/me');
check('suspended account is signed out', r.data.user === null);
r = await alice.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'brand new pass 9' });
check('suspended account cannot sign in', r.status === 403 && r.data.error === 'suspended', JSON.stringify(r.data));
r = await anon.req('GET', `/workers/${wid}`);
check('suspended maalem page hidden', r.status === 404);
r = await anon.req('GET', '/workers?trade=plumber&city=casablanca');
check('suspended maalem not in search', !r.data.items.some((w) => w.id === wid));
check('suspended maalem page gone for Google', (await page(`/maalem/x-${wid}`)).status === 404 && !(await (await page('/sitemap.xml')).text()).includes(wid));
r = await admin.req('POST', `/admin/users/${wid}/unsuspend`);
r = await alice.req('POST', '/auth/login', { email: `hassan${suffix}@test.ma`, password: 'brand new pass 9' });
check('restored account can sign in', r.status === 200);

// report + delete
r = await bob.req('POST', '/report', { type: 'worker', id: wid, reason: 'Faux profil' });
check('report', r.status === 200);
r = await alice.req('GET', '/me');
const pid = r.data.portfolio[0].id;
r = await bob.req('DELETE', `/portfolio/${pid}`);
check('others cannot delete my photo', r.status === 404);
r = await alice.req('DELETE', `/portfolio/${pid}`);
check('owner deletes photo', r.status === 200);
const gone = await fetch(`${BASE}/api/img/${key}`);
check('deleted photo is gone from storage', gone.status === 404);

// phone OTP (needs DEV_MODE=1)
const phone = '06' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const carol = new Client();
r = await carol.req('POST', '/auth/phone/start', { phone });
check('otp start (dev mode)', r.status === 200 && /^\d{6}$/.test(r.data.dev_code || ''), JSON.stringify(r.data));
const code = r.data.dev_code;
r = await carol.req('POST', '/auth/phone/verify', { phone, code: code === '000000' ? '111111' : '000000' });
check('wrong otp rejected', r.status === 400 && r.data.error === 'otp_invalid');
r = await carol.req('POST', '/auth/phone/verify', { phone, code });
check('new phone user asked for name first', r.status === 200 && r.data.needs_name === true && !carol.cookie, JSON.stringify(r.data));
r = await carol.req('POST', '/auth/phone/verify', { phone, code, name: 'Carol' });
check('phone sign-up completes', r.status === 200 && carol.cookie.startsWith('mid='), JSON.stringify(r.data));
r = await carol.req('POST', '/auth/phone/verify', { phone, code, name: 'Carol' });
check('otp is single use', r.status === 400);

// logout
r = await bob.req('POST', '/auth/logout');
const after = await bob.req('GET', '/me');
check('logout ends the session', r.status === 200 && after.data.user === null || bob.cookie === 'mid=');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
