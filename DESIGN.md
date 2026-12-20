# Maalem · معلّم — Design system ("Enseigne")

The look of the medina shop sign: flat panels hand-painted in a few strong colours, bold lettering in two scripts, a simple tool picture. Clients come first: the app is a tool for finding a tradesperson fast, so the sign world shows in the details (fascia, trade tiles, plates) and the rest stays calm and readable.

## Principles
- **Clients first.** Home is search + trade signs + city. Everything a client needs works signed out until the moment it must not.
- **Two scripts, always.** Every trade sign carries its name in the current language and in the other script (Arabic under French/English; French under Arabic). The brand is "Maalem | معلّم".
- **Flat paint, ink keylines.** Solid colour fields, 2–3px ink borders, small radii. No gradients, no gradient text, no glass, no offset shadows, no one-sided accent bars.
- **Honest copy.** Only "free for clients". "Vérifié" means the Maalem team checked the ID card (CIN) and phone number, nothing more. Never invent reviews or counts.
- **WCAG 2.2 AA**, RTL-first parity, 44px targets, visible cobalt focus.

## Colour
| Token | Value | Use |
|---|---|---|
| `--wall` | #edf0f3 | page ground (limewash) |
| `--panel` | #ffffff | cards, forms, sheets |
| `--ink` | #15171c | text, keylines, ink panels |
| `--ink-2` / `--muted` | #3b414b / #555d69 | secondary / tertiary text |
| `--rule` | #7d8794 | control borders (3:1+) |
| `--hair` | #c9d0d8 | decorative dividers only |
| `--cobalt` / `-deep` | #1d45b0 / #14317f | fascia, links, focus, selected |
| `--red` / `--red-text` | #c8301c / #ad2816 | building trades, errors |
| `--sun` / `-deep` | #f4be1a / #d9a40a | primary action (ink text on sun), stars |
| `--green` / `-deep` | #0b6e45 / #08583a | WhatsApp, "free for clients" |

Trade → paint (`TRADE_PAINT` in `i18n.js`): cobalt = water & air, sun = power, red = building & finish, green = wood & metal & garden, ink = vehicles, phones, moving, other.

## Type
- **Changa** (`--sign`, 500–800): headings, sign lettering, buttons, nav, tags. Latin + Arabic.
- **Readex Pro** (`--text`): body, forms. Latin + Arabic.
- Scale 14 / 16 / 20 / 25 / 31 / 39. Body 16, line-height 1.55 (1.75 in Arabic).

## Shape & space
Radii 4px (signs, buttons, inputs) and 8px (cards, sheets). Spacing 4 / 8 / 12 / 16 / 24 / 32 / 48. Column 640px on phone; two-column home and worker lists from 900px.

## Components
- **Fascia** (`.site-bar`): cobalt, 3px ink bottom rule, hanging-sign M mark, bilingual brand, FR / عربي / EN switch, account.
- **Nav**: bottom bar on phone with the sun "Publier" button; top strip from 900px.
- **Sign tile** (`.sign.paint-*`): painted square, inner frame, tool icon, name + second-script name. Selected = ink ring + check badge. The "Tous les métiers" tile expands the grid in place.
- **Worker card** (`.wcard`): ink plate with trade + city, then avatar, name, years, rating (or "no reviews yet").
- **Job card** (`.jcard`), **tags**, **buttons** (primary sun, WhatsApp green, ghost, text), **fields** with inline errors, **segmented tabs**, **steps**, **bottom sheet / centred dialog**, **lightbox**, **empty state** (dashed rule), **toast** (success only), skeletons, 404.

## Motion
Only with `prefers-reduced-motion: no-preference`: sign swing on select, sheet rise, skeleton shimmer, toast in. 150–400ms, `--ease-out`.

## Browser surfaces
Selection sun on ink, caret cobalt, accent-color cobalt, themed scrollbar, theme-color #1d45b0.
