# Worthy style guide

Source of truth for how Worthy looks. Tokens live in `brand.css` and are loaded by both the landing page (`index.html`) and the app (`app.html`). Brand decided 2026-12-09. A visual version is at `brand.html`.

## Logo

Updated 2026-12-22. The logo is the wordmark "Worthy" in dark green, with the green and gold swirl ring as the "o". The master artwork is `brand/original/worthy-logo-v2.png`, supplied by Sameer. The earlier ring-plus-text logo is kept in `brand/original/previous/` for reference only.

| File | Use |
| --- | --- |
| `brand/logo-full.png` | Full wordmark with the ring as the "o". For light surfaces. Transparent background. |
| `brand/logo-full-reverse.png` | Same wordmark with white letters and a lighter green on the ring, for deep green or dark surfaces. Gold is unchanged. |
| `brand/logo-mark.svg`, `brand/logo-mark-reverse.svg` | The ring alone, cut from the master (an SVG wrapper around a 256px image). For small spaces such as the app header. |
| `icon.svg`, `brand/icon-192.png`, `brand/icon-512.png` | App icon: reverse ring on a deep green rounded tile. |
| `brand/icon-maskable-512.png`, `brand/icon-maskable.svg`, `brand/apple-touch-icon.png` | Full-bleed tile with the ring inside the safe zone, for Android maskable and iOS. |

Rules:

- The wordmark is part of the logo artwork. Do not type "Worthy" beside it, and never rebuild it in a font. Use `logo-full*.png` wherever the name and logo appear together (landing header and footer, login, About, emails).
- Use the ring alone only where the name is already visible nearby or the space is square: app header, icons, favicons, step screens.
- In markup, use the `.logo` wrapper with both images. CSS in `brand.css` shows the right one on each surface, including dark theme. Add `lw` for the full wordmark and set its height only:
  `<span class="logo lw"><img class="std" src="brand/logo-full.png" alt="Worthy"><img class="rev" src="brand/logo-full-reverse.png" alt="Worthy"></span>`
  Ring only: `<span class="logo"><img class="std" src="brand/logo-mark.svg" alt=""><img class="rev" src="brand/logo-mark-reverse.svg" alt=""></span>`
- Minimum height 28px for the full wordmark and 24px for the ring. Keep clear space of half the ring width on all sides. Do not recolour, outline, rotate, stretch, add shadows, or redraw the logo.
- Tagline "Know Your Worth. Make It Worthy." is Poppins 600, with the second sentence in gold on dark surfaces. It is not part of the logo file.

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

- Headings, numbers: Poppins 600 or 700.
- Body, labels, buttons: Inter 400, 500, 600. Base size 15px in the app, 16px on the landing page.
- Money uses tabular numerals (`.num`) and the Indian grouping format with the ₹ sign.

## Shape and spacing

- Radius: cards 12px, hero and large panels 16px, buttons and inputs 8 to 10px, pills fully round.
- Tap targets at least 44px high.
- Layout is mobile first, with a side nav from 760px and a centred column up to 1180px on desktop.

## Rules for changes

1. Add or change colours in `brand.css` only, then use the variable. Do not paste hex values into components.
2. The landing page and the app must show the same logo, palette and fonts. Check both at 390px and 1280px wide, in light and dark.
3. Never ship an unofficial logo. If the mark changes, replace `brand/logo-full*.png` and `brand/logo-mark*.svg`, regenerate the icons and update this file.

## Worthy and Wellthy

Both apps should feel like one product. Wellthy (`wellthy/`) keeps its own copy of these styles, because it must be able to move out on its own.

- Wellthy uses the same colours, type, card shapes, navigation, top bar, buttons, sheets and messages. Its mark is the "e" (`wellthy/brand/logo-mark*.png`), used where Worthy uses the ring.
- Sign-in, passphrase, recovery key and unlock screens have the same layout and the same words. Change both apps together.
- `recovery.js` is the same file in both apps. It writes the note that goes with a copied, downloaded or printed recovery key. `tests/recovery.test.js` fails if the two copies differ.
