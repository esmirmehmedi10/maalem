# Maalem

A mobile-first marketplace to find tradespeople in Morocco (plumbers, electricians, mechanics and more).
Workers show their past work with photos, clients post requests and receive offers, everyone talks on WhatsApp.

- Languages: French, Arabic (right-to-left), English
- Sign-in: phone number (or email) + password, Google, phone number + SMS code
- French, Arabic (right to left) and English
- Hosting: one Cloudflare Worker (serves the site and the API), Cloudflare D1 (database)
- No build step. No framework. Vanilla JS in `public/`.

## What's in the box

| Path | What it is |
| --- | --- |
| `public/` | The website (HTML, CSS, JS, fonts) |
| `public/js/i18n.js` | Every piece of text in FR / AR / EN, trade and city names |
| `src/index.js` | Worker entry point: sends `/api/*` to the API, everything else to `public/` |
| `functions/api/[[path]].js` | The whole API (auth, workers, requests, offers, reviews, photos) |
| `functions/_lib/constants.js` | The list of trades and cities |
| `schema.sql` | Database tables |
| `tests/api.test.mjs` | 52 checks for the API |

## Deploy from your phone

1. **GitHub**: push this folder to a repository named `maalem`.
2. **Cloudflare**: Workers & Pages → Create application → import the `maalem` repository.
   - Project name: `maalem` (must match `name` in `wrangler.toml`)
   - Build command: leave empty
   - Deploy command: `npx wrangler deploy` (the default)
3. Tap Deploy. The database is declared in `wrangler.toml` (`maalem-db`), so the site finds it by itself.
   If you ever create a new database, run `schema.sql` on it (D1 → your database → Console) and put its id in `wrangler.toml`.

Every push to `main` redeploys the site. When it finishes, open the `*.workers.dev` link and create an account.

## Turn on the other sign-in methods

**Google**: in Google Cloud Console create an OAuth "Web client ID", add your site address under authorized JavaScript origins, then uncomment `[vars]` in `wrangler.toml` and paste the client ID.

**Phone + SMS**: needs an SMS provider. The code uses Twilio. In the Worker add three secrets under Settings → Variables and Secrets:
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (your Twilio sender number or ID).
Without them the phone tab is hidden. Check that your provider can deliver SMS to Moroccan numbers and what it costs.

**Checking new accounts.** When someone signs up with a password, Maalem first sends a 6-digit code to the phone number (by SMS, with the Twilio secrets above) or to the e-mail address (with Resend, below), and creates the account only once the code is entered. A channel that is not set up is skipped: the account is created straight away, as before. Accounts that already exist are not affected.

**E-mail codes** use [Resend](https://resend.com). Resend only sends to other people from a domain you own and have verified there (a `workers.dev` address cannot be used), so you need your own domain first. Then add two secrets: `RESEND_API_KEY` (from Resend → API Keys) and `MAIL_FROM`, for example `Maalem <codes@yourdomain.ma>`.

**Support WhatsApp** (recommended): set `SUPPORT_WHATSAPP` (a Moroccan number such as `0612345678`) under `[vars]` in `wrangler.toml` or in the Worker's variables. It adds a "Support WhatsApp" link in the footer and is what the "Forgot your password?" sheet offers when there is no SMS. Without it, that sheet says recovery is not available yet.

**Never** set `DEV_MODE` on the live site: it returns the SMS code in the response (it exists only for local testing, in `.dev.vars`).

## Maalem Pro (worker subscription)

Clients use Maalem for free. Maalems can keep a free page, or take **Pro**: 49 DH for 30 days, or 490 DH for a year (about 41 DH a month, 98 DH less than twelve months). The **first payment comes with one month free**: pay one month, get two (a year gives 13 months). The free month is given once per phone number, even if the account is deleted and made again.

| | Free | Pro |
|---|---|---|
| Page in search, WhatsApp button | yes | yes |
| Work photos | 3 | 30 |
| Answer client requests | no | yes |
| Listed first, Pro badge | no | yes |

**How a payment works.** Each maalem chooses monthly or yearly and gets a payment code (`MLM-XXXXX`). They pay by bank transfer or Cash Plus / Wafacash with that code as the reference, then tap "J'ai payé" (which also opens WhatsApp to send you the receipt). Nothing turns on by itself: you open **Compte → Administration**, check that the money with that code is on your account, and press *Activer 1 mois* or *Activer 1 an* (the plan they asked for is highlighted, and the card says when the free month will be added). You can also look up any code there. Pro never renews by itself.

**Settings to add** in Cloudflare → Workers → maalem → Settings → Variables and Secrets. Add them as **Secret** so they stay private and survive every deploy (the repository is public, so never put them in `wrangler.toml`):

| Name | What |
|---|---|
| `ADMINS` | Your own phone number and/or e-mail, comma separated. Only these accounts see the Administration page. |
| `PAY_NAME` | The account holder name clients must pay to. |
| `PAY_RIB` | Your RIB (24 digits). |
| `PAY_BANK` | Your bank's name. |
| `SUPPORT_WHATSAPP` | Where "J'ai payé" sends the receipt (see above). |
| `PRO_PRICE_DH` | Optional. Price per 30 days; 49 if unset. |
| `PRO_YEAR_PRICE_DH` | Optional. Price per 365 days; 490 if unset. |

Until `PAY_NAME` is set, the payment page says payment details are coming soon.

**Keeping people from going around the payment.** Phone numbers (also spaced out, with +212 or in Arabic digits), e-mails, links, `wa.me` and `@handles` are refused in names, page text, requests, offers, reviews and photo captions; contact only goes through Maalem's WhatsApp button. Answering requests needs Pro. The Terms say accounts that share contact details can be suspended without refund. Limits: a number written *inside a photo* is not detected (use *Signaler* and remove the account), and someone could get a second free month with a different phone number (it only comes with a real payment, so the loss is small).

## Administration page

Signed in with an account listed in `ADMINS`, open **Compte → Administration**:

- **Summary**: active Pro, money confirmed this month, payments to check, open reports, and how many maalems and accounts there are.
- **Payments to check**: confirm a payment (*Activer 1 mois* / *Activer 1 an*) or refuse it.
- **Reports** ("Signaler"), grouped by page or request: suspend the account, remove the request, delete a photo (for example one showing a phone number), or dismiss.
- **Pro ending**: maalems whose Pro ends within 7 days or ended in the last 7 days, with a button that opens WhatsApp with a reminder. The maalem also sees a notice on their own account page.
- **Find an account** by payment code, phone number or e-mail, then: activate Pro, mark or unmark **Vérifié** (only after seeing their CIN and checking their number), make a **password reset link** (valid 24 hours, once; it signs out their other sessions), or suspend / restore the account.

A suspended account is signed out, cannot sign in again, its page is hidden from search and its open requests are removed.

## Sharing and new offers

- **Partager ma page** (Compte, or the maalem's own page): the page link to copy, buttons to send it on WhatsApp or Facebook, the phone's share menu, and a QR code to download or print as an A4 poster. The QR code is drawn in the browser by `public/js/vendor/qrcode.js` (qrcode-generator, MIT licence); nothing is sent to another service. Visitors also get a *Partager* button on every maalem page.
- **New offers**: clients see a red count on the *Compte* tab, a "1 nouvelle offre" tag on the request, and a *Nouveau* tag on each offer that arrived since they last opened the request. An offer whose price or message is changed counts as new again.

## Pages Google can read

The app itself lives behind `#/…` addresses, which search engines don't index. So the worker also serves plain pages, filled in on the server:

- **Each maalem:** `/maalem/<name>-<trade>-<city>-<id>`, with photos, reviews, rating and a "Contact on WhatsApp" button. If the name or trade changes, the old address redirects (301) to the new one. No phone number is ever on these pages: contact still goes through the app.
- **Each trade, and each trade in a city:** `/plombier`, `/plombier/casablanca`, … listing the maalems (Pro first). A trade or city page with no maalem yet is marked `noindex`.
- **`/sitemap.xml`** lists every maalem and every trade/city page that has maalems; **`/robots.txt`** points to it and keeps `/api/` out.
- Shared links show a preview card (title, description, the latest work photo, or `public/og.png`).

"Partager ma page" and the QR code now use the readable address. Old `#/w/<id>` links and QR codes already printed keep working. When someone opens one of these pages, the app starts on the same maalem or on the home page filtered to that trade and city.

**After it's live:** add the site in [Google Search Console](https://search.google.com/search-console), then submit `https://<your site>/sitemap.xml` under *Sitemaps*. Pages show up in Google within days to a few weeks.

## Photos

By default photos are stored in the D1 database (resized to under 900 KB in the browser), which needs no extra setup.
For more volume, enable R2 in the Cloudflare dashboard, create a bucket named `maalem-uploads`, and uncomment the `[[r2_buckets]]` block in `wrangler.toml`. New photos then go to R2 automatically.

## Everyday tasks

- **Give a worker the "Verified" badge**: D1 console → `UPDATE profiles SET verified = 1 WHERE user_id = '...';`
- **Read reports**: `SELECT * FROM reports ORDER BY created_at DESC;`
- **Remove a bad account**: `DELETE FROM users WHERE id = '...';` (their profile, photos, requests and offers are removed with it)
- **Add a trade or city**: add its key in `functions/_lib/constants.js`, then its three names in `public/js/i18n.js` (and an emoji in `TRADE_EMOJI`).
- **Rename the site**: change `BRAND` at the top of `public/js/app.js` and the texts in `public/index.html`.

## Run it on a computer

```
npm install
echo "DEV_MODE=1" > .dev.vars
# optional, to try Pro locally: add ADMINS=<your test number>, PAY_NAME, PAY_RIB, PAY_BANK to .dev.vars
npm run db:local
npm run dev            # http://localhost:8788
node tests/api.test.mjs
```

## Security notes

- Passwords are hashed with PBKDF2 (SHA-256, 100,000 rounds, per-user salt). Sessions are random tokens kept in an HttpOnly cookie; only their hash is stored.
- Every write request must carry an `X-Requested-With` header and a matching `Origin`, which blocks cross-site forgery.
- Sign-in, sign-up, SMS codes, posts, offers, reviews, uploads and reports are rate limited.
- Photos must be real JPEG files, are re-encoded in the browser, and can only be attached by the account that uploaded them.
- WhatsApp numbers are only shown to signed-in people.
- Page text is always inserted as plain text, never as HTML.

## Not included yet

Push or email notifications, in-app chat, card or automatic payments (Pro payments are confirmed by hand on the Administration page), and a phone-number change flow.
