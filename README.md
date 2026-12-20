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

**Support WhatsApp** (recommended): set `SUPPORT_WHATSAPP` (a Moroccan number such as `0612345678`) under `[vars]` in `wrangler.toml` or in the Worker's variables. It adds a "Support WhatsApp" link in the footer and is what the "Forgot your password?" sheet offers when there is no SMS. Without it, that sheet says recovery is not available yet.

**Never** set `DEV_MODE` on the live site: it returns the SMS code in the response (it exists only for local testing, in `.dev.vars`).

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

Push or email notifications, in-app chat, payments, an admin screen (use the D1 console), and a phone-number change flow.
