# Maalem · معلّم — Design system ("Nuit")

A calm night-time workshop: near-black ground, saffron for the one thing to do, one family (Cairo) for Arabic and Latin. A full light theme mirrors every token; people switch with the sun/moon button in the header. Dark is the default; the choice is saved on the device (`localStorage.theme`) and applied before first paint by `public/js/theme.js`.

## Principles
- **Clients first.** Home: "Un problème ? Un maalem.", problem search, city, trade tiles.
- **One accent.** Saffron marks the main action, the selected tile and the current tab. Everything else is greys.
- **Two scripts.** Each trade tile shows its name in the other script in the corner.
- **Honest copy.** Only "free for clients". "Vérifié" = ID card (CIN) + phone checked by the Maalem team.
- **WCAG 2.2 AA** in both themes, RTL parity, 44px targets, visible focus (saffron in dark, ink in light).

## Tokens (dark / light)
| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | #111214 | #ffffff | page |
| `--surface` | #1b1d20 | #f6f5f2 | cards, tiles, sheets |
| `--surface-2` | #24272b | #ecebe7 | raised, skeletons |
| `--field` | #1b1d20 | #ffffff | inputs |
| `--line` / `--line-strong` | #2c2f34 / #6a6f77 | #e4e1db / #8a867e | hairlines / control borders |
| `--text` / `-2` / `-3` | #f2efe9 / #bdb9b1 / #959189 | #141414 / #47443e / #67635b | text |
| `--accent` | #ffb020 | #ffb020 | buttons, selected (ink text on it) |
| `--accent-text` | #ffb020 | #8f5600 | links, saffron as text |
| `--icon` / `--tone` | #ffb020 / #4a3812 | #141414 / #ffc95c | pictograms |
| `--ok-text` | #5fd39a | #0b6e45 | "free for clients", open |
| `--danger` | #ff7a69 | #b8321c | errors |
| `--wa` | #17804a | #17804a | WhatsApp button (white text) |

## Type
Cairo 400–800 for everything. Headings 800; hero 32–40px, line-height 1.05 (1.3 in Arabic). Scale 14 / 16 / 20 / 25 / 32 / 40.

## Shape & space
Radii 12px (controls) and 16px (cards, tiles), 20px sheets. 1px borders. Spacing 4 / 8 / 12 / 16 / 24 / 32 / 48. Column 640px on phone; two columns from 900px.

## Components
Header (saffron dot mark, wordmark, language switch, theme button, account) · bottom nav (current tab has a saffron bar, "Publier" in saffron; top strip from 900px with a filled "Publier") · trade tile (2 columns on phone, 4 on desktop, "Tous les métiers" spans the row) · worker card · job card · tags · buttons (primary saffron, ghost, WhatsApp, text) · fields with inline errors · segmented control · steps · sheets and lightbox · empty state (dashed) · toast · 404.

## Motion
Only with `prefers-reduced-motion: no-preference`: tile press, sheet rise, skeleton pulse, toast rise.
