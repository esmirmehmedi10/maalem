# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Clients (primary):** people in Moroccan cities who need a tradesperson, often urgently (a leak, a power cut, a broken car). Mostly on mid-range or cheap Android phones, often on mobile data. They read French, Arabic or Darija; many are more at ease in Arabic/Darija than in French. Job: find a trustworthy maalem in their city and talk to them on WhatsApp, or post a request and receive priced offers.
- **Workers (maalems):** plumbers, electricians, painters, masons, mechanics and other trades. WhatsApp-native; many have no email they use; French literacy varies. Job: show past work with photos, get found in their city, answer client requests with a price.

The home screen serves clients first; workers have a clear but secondary entry point (confirmed by the owner, 2026-12-20).

## Product Purpose

Maalem (معلّم, "master craftsman") connects clients with tradespeople in Morocco. Workers keep a profile with photos of past work and reviews; clients browse by trade and city or post a request and receive offers; everyone talks on WhatsApp. Success: a client with a problem reaches a suitable maalem on WhatsApp quickly, and maalems get real work from it.

## Positioning

Built for how trades already work in Morocco: WhatsApp is the contact channel, prices are in dirhams, all three languages (FR / AR right-to-left / EN) are first-class, and the vocabulary is the maalem's own.

## Operating Context

- Contact happens outside the app, on WhatsApp, with a pre-filled greeting.
- Clients can browse without an account; seeing a WhatsApp number, posting a request, sending an offer or a review requires an account (WhatsApp numbers are shown only to signed-in people, to protect workers from spam).
- The marketplace is new: at launch (Dec 2026) there were 0 worker profiles and 0 open requests, so empty states are the first experience for many visitors.

## Capabilities and Constraints

- Sign-in: email + password today. Phone + SMS code exists in code and turns on when Twilio secrets are set. Google sign-in turns on with a client ID. No password-reset email (no email provider configured).
- Trades and cities are fixed lists (`functions/_lib/constants.js`), 21 trades and 23 cities; labels in `public/js/i18n.js`.
- Stack: one Cloudflare Worker serving static files from `public/` and the API; D1 database; no build step, no framework, vanilla JS. Every push to `main` redeploys the live site.
- Not built: notifications, in-app chat, payments, admin screen, neighbourhood-level location.

## Brand Commitments

- Name: Maalem / معلّم.
- Pricing: clients use Maalem for free; workers will pay (now or later). Never promise "free" for workers; "free for clients" is true.
- "Vérifié" means the Maalem team checked the worker's ID card (CIN) and phone number (confirmed by the owner, 2026-12-20). Maalem does not guarantee the work itself.

## Evidence on Hand

No real worker photos, reviews or testimonials exist yet. Do not fabricate workers, counts, ratings or testimonials on the live site.

## Product Principles

1. The client with a problem comes first: every screen offers them a next step, even when the marketplace is empty.
2. WhatsApp is identity and channel; ask for as little as possible before people can act.
3. Arabic is not a translation afterthought: right-to-left, Arabic type and Moroccan wording are first-class.
4. Trust is explained, not implied: say what was checked and what was not.
5. Light and fast on cheap phones and slow networks.

## Accessibility & Inclusion

Low-end Android screens outdoors (contrast, large targets), variable literacy (pictograms plus words), three languages including right-to-left, screen-reader basics (labels, announcements). Target WCAG 2.2 AA.
