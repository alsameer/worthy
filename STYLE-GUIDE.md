# Worthy style guide

Source of truth for how Worthy looks. Tokens live in `brand.css` and are loaded by both the landing page (`index.html`) and the app (`app.html`). Brand decided 2026-12-09. A visual version is at `brand.html`.

## Logo

The logo is a ring of two crescents, deep green on the left and gold on the right, above or beside the word "Worthy". The master artwork is `brand/original/worthy-logo-original.png` (stacked lockup) and `brand/original/worthy-mark-original.png` (ring only), both supplied by Sameer.

| File | Use |
| --- | --- |
| `brand/logo-mark.svg` | Ring only, vector trace of the supplied mark. For light surfaces. |
| `brand/logo-mark-reverse.svg` | Same ring with a lighter green, for deep green or dark surfaces. Gold is unchanged. |
| `icon.svg`, `brand/icon-192.png`, `brand/icon-512.png` | App icon: reverse ring on a deep green rounded tile. |
| `brand/icon-maskable-512.png`, `brand/apple-touch-icon.png` | Full-bleed tile with the ring inside the safe zone, for Android maskable and iOS. |

Rules:

- Wordmark is "Worthy" in Poppins 700, deep green `#06392A` on light surfaces and white on deep green or dark surfaces. Use the `.wordmark` class. Never use another weight or typeface.
- Wordmark sits to the right of the ring with a 10px gap, or below it when stacked. Ring height is about 1.8 times the wordmark cap size.
- In markup, always use the `.logo` wrapper with both images. CSS in `brand.css` shows the right one on each surface, including dark theme:
  `<span class="logo"><img class="std" src="brand/logo-mark.svg" alt=""><img class="rev" src="brand/logo-mark-reverse.svg" alt=""></span>`
- Minimum ring size 24px. Keep clear space of half the ring width on all sides. Do not recolour, outline, rotate, stretch, add shadows, or redraw the ring with CSS or a stroked circle.
- Tagline "Know Your Worth. Make It Worthy." is Poppins 600, with the second sentence in gold on dark surfaces.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--dg` deep green | `#06392A` | Hero, nav, login, headings and body text on light |
| `--g` brand green | `#006845` | Primary buttons, links, positive amounts |
| `--gold` | `#E3B450` | Accent buttons, highlights |
| `--lgold` light gold | `#F0C860` | Gold text on deep green, active nav |
| `--tint` | `#DDF0E5` | Soft green fills, icon tiles |
| `--br` burnt amber | `#B45309` | Liabilities and negative amounts |
| `--bg` / `--card` | `#F4F5F7` / `#FFFFFF` | Page and card surfaces |
| `--line` / `--field` | `#E3E6EA` / `#CBD2DA` | Dividers and input borders |
| `--mut` | `#556070` | Secondary text (4.5:1 on white) |
| `--on-dg2`, `--on-dg3` | `#CFE3D8`, `#A3C2B3` | Secondary text on deep green |

Gold text is only used on deep green. On light surfaces use `--g` for emphasis. Dark theme tokens are in `styles.css` and keep the same names.

## Typography

- Headings, numbers, wordmark: Poppins 600 or 700.
- Body, labels, buttons: Inter 400, 500, 600. Base size 15px in the app, 16px on the landing page.
- Money uses tabular numerals (`.num`) and the Indian grouping format with the ₹ sign.

## Shape and spacing

- Radius: cards 12px, hero and large panels 16px, buttons and inputs 8 to 10px, pills fully round.
- Tap targets at least 44px high.
- Layout is mobile first, with a side nav from 760px and a centred column up to 1180px on desktop.

## Rules for changes

1. Add or change colours in `brand.css` only, then use the variable. Do not paste hex values into components.
2. The landing page and the app must show the same logo, palette and fonts. Check both at 390px and 1280px wide, in light and dark.
3. Never ship an unofficial logo. If the mark changes, replace `brand/logo-mark*.svg`, regenerate the icons and update this file.
