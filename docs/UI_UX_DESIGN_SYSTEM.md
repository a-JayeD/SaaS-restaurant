# UI / UX Design System

> Visual language, tokens, components and interaction rules for Restaurant OS.
> Redesigned December 2026 (D-65…D-71): one bright theme for daylight, emerald brand, soft motion. Tokens live in `src/styles/app.css`, which is the source of truth.

---

## 1. Design principles

| # | Principle | In practice |
|---|---|---|
| 1 | **Clarity beats decoration** | Glass appears on chrome and overlays only. Content sits on calm, high-contrast surfaces |
| 2 | **Recognize, don't read** | Icon + Bangla label + English helper on every important action. Status = colour + icon + text + shape |
| 3 | **Same place, every time** | Primary action always bottom, full width, in the thumb zone. Back always top-left. Destructive never next to primary |
| 4 | **One obvious next step** | Each screen has exactly one primary (filled) action |
| 5 | **Instant feedback** | Visual press state ≤ 80 ms. Haptic tick. Success/error is unmistakable |
| 6 | **Type less** | Steppers, chips, keypads and presets instead of keyboards. Text input only for names, notes and descriptions |
| 7 | **Smooth, never slow** | Motion explains where things went and never blocks a tap (§6) |
| 8 | **Forgiving** | Undo for kitchen taps, confirm for irreversible actions, idempotent retries, nothing lost on network blips |

## 2. Visual foundation

### 2.1 Colour tokens

CSS variables in `src/styles/app.css`. There is one light theme, for every role and screen (D-65).

| Token | Value | Use |
|---|---|---|
| `--bg-base` | `#F4F7F5` | App background |
| `--surface-solid` / `--surface-2` | `#FFFFFF` / `#EFF4F1` | Cards / quiet fills |
| `--border` | `#DFE7E2` | Dividers, inputs |
| `--text-1` / `--text-2` / `--text-3` | `#0D1B15` / `#43544B` / `#62726A` | Primary / helper / captions (never actions) |
| `--brand` / `--brand-pressed` | `#0A7A4B` / `#075C38` | Primary buttons, active navigation, links |
| `--brand-deep`, `--lime` | `#06301F`, `#C9F26B` | Hero card ground and its accent |
| `--food` | `#F26A1B` | Food and menu icons only |

**Status colours are reserved** and always come with an icon and a word:

| Hue | Solid | Tint | Meaning |
|---|---|---|---|
| green | `#12804D` | `#DFF5E8` | Free table, ready order, paid |
| rose | `#D22B3B` | `#FDE7E9` | Occupied table, destructive, error |
| amber | `#B45309` | `#FDF0D3` | Cooking, partial payment, late |
| blue | `#1B67CC` | `#E2EEFD` | New order, info |
| violet | `#6F43C4` | `#EEE7FB` | Due (বাকি) |
| yellow | `#FFE08A` | — | কাস্টমাইজ অপশন on orders and kitchen tickets |

> Red means occupied (required by the brief) and also danger. They are told apart by shape and icon: occupied tables are tinted cards with a people icon, destructive actions are buttons that always open a confirm dialog.

### 2.2 Glass

`.glass` (86 % white, 20 px blur) is used on the top bar, bottom menu, action bar, sheets and toasts only. Cards are opaque. `prefers-reduced-transparency` makes it solid.

### 2.3 Typography

| Role | Size / line-height (px) | Weight | Notes |
|---|---|---|---|
| Display (KPI numbers) | 34 / 42 | 700 | Tabular numerals |
| Title 1 (screen title) | 28 / 36 | 700 | |
| Title 2 (section) | 22 / 30 | 600 | |
| Title 3 (card title, table label) | 19 / 26 | 600 | |
| Body | 17 / 26 | 400–500 | Bangla needs ≥ 1.5 line-height for matras and conjuncts |
| Label (buttons, primary Bangla) | 17 / 24 | 600 | |
| Helper (English helper under Bangla) | 13 / 18 | 500 | `--text-2`, never smaller than 13 |
| Caption | 12 / 16 | 500 | Timestamps only |
| Kitchen ticket table label | 32 / 38 | 800 | |
| Kitchen item line | 22 / 30 | 600 | Quantity `× 2` in 700 |

**Font:** Anek Bangla (variable, one family for Bangla and Latin, self-hosted WOFF2 subsets, `font-display: swap`), falling back to `"Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", system-ui`.

Bangla is optically smaller than Latin at the same size. `[lang="bn"]` spans get `font-size: 1.05em` in mixed labels.

### 2.4 Spacing, radius, elevation, layout

| Token family | Values |
|---|---|
| Spacing (4-pt) | 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 |
| Screen padding | 16 phone, 24 tablet, 32 desktop |
| Radius | `xs 8` inputs-inner, `sm 12` chips-square, `md 16` buttons, `lg 20` cards, `xl 28` sheets/dialogs, `pill 999` chips/badges |
| Shadow e1 | `0 1px 2px rgba(9,38,25,.05), 0 4px 14px rgba(9,38,25,.05)` |
| Shadow e2 | `0 2px 6px rgba(9,38,25,.06), 0 14px 32px rgba(9,38,25,.10)` |
| Shadow e3 | `0 10px 28px rgba(9,38,25,.14), 0 28px 70px rgba(9,38,25,.20)` |
| Breakpoints | `sm 360` · `md 600` · `lg 900` (tablet landscape / kitchen two-column) · `xl 1200` |
| Grid | Table grid: 2 cols (< 600), 3 (600–899), 4–6 (≥ 900). Tile min 150 × 120 |
| Safe areas | `env(safe-area-inset-*)` padding on bars |

### 2.5 Iconography

- **Library:** Phosphor Icons. Use the **fill** or **duotone** weight for actions and statuses (more recognizable), and the regular weight for navigation-inactive states.
- **Sizes:** 24 (inline/nav), 28 (lg buttons), 32 (xl/kitchen buttons), 48–64 (empty states, success).
- **Custom set** (`src/components/icons/`): table-with-chairs, serving-hand (picked up), bottle (water), cup (tea/coffee), plate, bKash/Nagad/Rocket generic "mobile wallet" glyph (no brand logos), cash notes.
- **Concept → glyph mapping** (stable across the app):

| Concept | Glyph concept | Colour |
|---|---|---|
| Available table | check inside circle on table | green |
| Occupied table | two people | red |
| New order | bell | blue |
| Preparing | cooking pot with steam / flame | amber |
| Ready | check-circle | green |
| Picked up | hand carrying plate | slate |
| Cancelled | x-circle | slate |
| Take more order | plus-circle on fork-knife | brand |
| Make bill | receipt | brand |
| Payment received | hand with coins / banknotes | green |
| Due | hourglass | violet |
| Table empty | broom / table-check | green |
| Changed (kitchen) | pencil-circle | amber |
| Late | timer with exclamation | amber |
| Audio help | speaker-wave | brand |

## 3. Bilingual label system

Every user-facing string lives in `src/i18n/messages/*.ts` as `{ bn, en }`. The `<Label k="make_bill" />` component renders according to the user's mode:

| Mode | Button render | Chip render | Title render |
|---|---|---|---|
| `bn_en` (default) | **বিল তৈরি** (17/600) over *Make Bill* (13/500, `--text-2`) | `নগদ · Cash` | Bangla title, English subtitle |
| `bn` | **বিল তৈরি** | `নগদ` | Bangla only |
| `en` | **Make Bill** | `Cash` | English only |

Rules:

1. Bangla first, English helper second, in every bilingual pair.
2. Each language span carries `lang="bn"` / `lang="en"` for screen readers and font selection.
3. Labels never truncate on primary actions. They wrap to two lines and the button grows in height.
4. Numbers use Latin digits everywhere (D-66). Money: `৳ 1,25,000` via `Intl.NumberFormat('en-IN')`.
5. Relative times use simple words: `এইমাত্র / just now`, `৫ মিনিট / 5 min`.

**Core vocabulary** (natural Bangladeshi usage):

| Key | বাংলা | English |
|---|---|---|
| new_order | নতুন অর্ডার | New Order |
| select_table | টেবিল নির্বাচন | Select Table |
| take_more_order | আরও অর্ডার | Take More Order |
| confirm_order | অর্ডার নিশ্চিত | Confirm Order |
| start_preparing | রান্না শুরু | Start Preparing |
| ready | তৈরি হয়েছে | Ready |
| picked_up | নিয়ে গেছি | Picked Up |
| make_bill | বিল তৈরি | Make Bill |
| payment_received | টাকা গ্রহণ | Payment Received |
| fully_paid | সম্পূর্ণ পরিশোধ | Fully Paid |
| partially_paid | আংশিক পরিশোধ | Partially Paid |
| due | বাকি | Due |
| table_empty | টেবিল খালি | TABLE IS EMPTY NOW |
| available | খালি | Available |
| occupied | ব্যস্ত | Occupied |
| preparing | রান্না হচ্ছে | Preparing |
| changed | পরিবর্তন | Changed |
| cancel | বাতিল | Cancel |
| undo | ফিরিয়ে নিন | Undo |
| try_again | আবার চেষ্টা করুন | Try again |
| no_internet | ইন্টারনেট নেই | No internet |
| owner_pin | মালিকের পিন | Owner PIN |

## 4. Components

All interactive components have a minimum hit area of 48 × 48 px even when the visual is smaller.

### 4.1 Buttons

| Variant | Visual | Use |
|---|---|---|
| `primary` | Filled `--brand`, white label | Forward action (Confirm, Make Bill, Save) |
| `success` | Filled green | Positive completion (Fully Paid confirm, Ready, Table empty) |
| `warning` | Filled amber | Start Preparing |
| `danger` | **Outlined** red + warning icon (filled red only inside confirm dialogs) | Void, deactivate, archive |
| `neutral` | Frost surface + border | Secondary options |
| `ghost` | Text + icon, no fill | Tertiary (never for important actions) |

| Size | Height | Icon | Use |
|---|---|---|---|
| `md` | 48 | 24 | Forms, secondary |
| `lg` | 56 | 28 | Main operational actions (default for waiter/owner primary) |
| `xl` | 64 | 32 | Kitchen actions, Picked Up, payment confirm |

States: **pressed** scale 0.97 + darker fill (80 ms) · **loading** spinner replaces the icon, the label stays and the button is locked (prevents double taps, while idempotency is the real guard) · **disabled** 40 % opacity **plus** a visible reason line beneath ("বিল এখনও হয়নি / Not billed yet") · **success flash** the icon morphs to a check for 600 ms.

`ActionButton` layout: `[icon] বাংলা label / English helper`, left-aligned in full-width bars, centred in tiles.

### 4.2 Operational components

| Component | Spec |
|---|---|
| **BottomActionBar** | Glass, fixed above the bottom menu (`bottom: var(--nav-space)`), so a button can never sit under it (D-71). Holds one primary, or one primary and one neutral. Task-flow screens hide the bottom menu |
| **BottomNav** | Glass, 64 px + safe area. 4–5 items, icon (fill when active) + Bangla label (+ English in `bn_en` as 11 px second line). Badge for counts |
| **TopBar** | Glass. Back (left), title, one contextual action, and on main screens the language choice বাং · EN · both. Shows the offline dot |
| **TableTile** | 150 × 120 min. Available: frost card, 2 px green border, check badge, "খালি / Available". Occupied: red tint fill, 2 px red border, people icon, "ব্যস্ত / Occupied", elapsed time, order count, kitchen progress dots (amber = preparing, green = ready). Ready badge pulses once on arrival |
| **OrderCard** | Order number, creator avatar + name, StatusBadge, item list (qty × name, chips), time. Tap → detail/actions |
| **KitchenTicket** | White card, 2 px status border. Header: `#101` + **টেবিল 04** (32 px) + elapsed timer. Lines 22 px, yellow customization tags, note in a callout. One `xl` action at the bottom. Changed lines: strikethrough + amber "পরিবর্তন" pill. Late: amber pulsing border (static in reduced motion) |
| **ReadyCard** | Green tint, order + table large, items, "অর্ডার নিয়েছেন / Ordered by", minutes since ready, `xl` **নিয়ে গেছি / Picked Up** |
| **MenuItemRow** | 72–88 px. Thumb 56 × 56 (r 12, lazy), names (bn 17/600, en 13), price (tabular), QuantityStepper on the right. Unavailable: 50 % opacity, "নেই / Unavailable" pill, stepper hidden |
| **QuantityStepper** | `−` [qty] `+`, each button 48 × 48, qty 20/700. Long-press `+` repeats. `−` at 1 becomes trash (remove) on review screens |
| **ChipGroup** | Pill chips, 48 px tall (FR-UX-03; changed from 40 px in the Prompt 3 layout audit). Selected = filled + check icon (not colour alone). Multi or single select |
| **Sheet** | Glass bottom sheet, r 28 top corners, drag handle, max 90 vh, focus-trapped (Radix Dialog). Spring open (§6) |
| **ConfirmDialog** | Title question in Bangla + English, one-line consequence, two `lg` buttons stacked: confirm (variant per action) on top, **না / No** below |
| **Toast / Snackbar** | Glass, bottom above the action bar, 4 s (8 s with action such as Undo). Icon + bilingual text. Announced via `aria-live="polite"` (errors `assertive`) |
| **ReadyBanner** | Glass green-tinted strip under the TopBar for waiters: "২টি অর্ডার তৈরি / 2 orders ready" + chevron. Slides down on new ready |
| **NumericKeypad** | 3 × 4 grid, keys 64 px, digits 28/600, ⌫ and `00`. Used for money and prices. Avoids system keyboard layout confusion |
| **PinPad** | 4–6 dots + NumericKeypad. Wrong PIN = shake + "আর ৩ বার চেষ্টা / 3 tries left". Locked state shows a countdown |
| **MoneyText** | `৳` + tabular digits. Size variants. Negative/removed shown with strikethrough rather than minus colour only |
| **StatusBadge** | Pill: icon + Bangla (+ English in `bn_en`). Colours per §2.1. Never colour alone |
| **AdjustSheet** | Line name, original qty, down-only stepper, reason ChipGroup (required), stage badge, conditional PinPad, save |
| **PaymentOptionCard** | Large selectable card (≥ 88 px) for Fully Paid / Partial / Due with icon, label, one-line explanation |
| **ReceiptView** | Paper-white card, monospace-free, prints via `print.css` at 58/80 mm |
| **EmptyState** | Illustration (SVG, ≤ 6 KB), title, one-line hint, one action |
| **Skeleton** | Shimmer blocks shown only after 300 ms of loading (avoids flashes). No shimmer in reduced motion |
| **OfflineBanner** | Amber glass strip: "ইন্টারনেট নেই — দেখছেন শেষ তথ্য / No internet — showing last data" |

### 4.3 Forms

- Inputs 56 px tall, r 16, label above (bilingual), helper/error below with icon.
- Phone input: fixed `+880` prefix block, `inputmode="numeric"`, auto-format `1712-345678`.
- Password input: eye button to show or hide, `123` chip to switch the keypad.
- Validate on blur and submit. Errors in plain words: "সঠিক মোবাইল নম্বর দিন / Enter a valid mobile number".
- Never more than ~6 fields per screen on phone. Group with section headers.

## 5. Interaction patterns

| Pattern | Rule |
|---|---|
| Primary action placement | Bottom, full width, in `BottomActionBar`. Same position across waiter screens (Confirm Order, Generate Bill, Confirm Payment, Table Empty) |
| Destructive actions | Never in the primary slot. Outlined danger + ConfirmDialog + reason when financial |
| Confirmation | Only for irreversible or financial actions: close table, void bill/payment, write off, deactivate, archive, settle payment (the payment screen's confirm button is the confirmation) |
| Success | Full-screen moments for *Order sent* and *Payment done* (≤ 900 ms then actionable). Toasts for minor saves |
| Errors | Inline at the field. Toast for action errors with a bilingual message from the error catalog and a fix action ("সরিয়ে দিন / Remove them"). Never show raw codes |
| Loading | Button-level spinners for actions. Skeletons for lists after 300 ms. Never block the whole screen except during settlement |
| Realtime updates | Changes animate in place (colour crossfade, item slide). New tickets and ready orders also vibrate the device |
| Optimistic UI | Kitchen status changes and availability toggles only. Never money |
| Undo | Kitchen status changes (15 s snackbar) |
| Back navigation | Hardware back works everywhere. Unsaved carts/drafts persist (Zustand) so back never loses an order in progress |
| Haptics | `navigator.vibrate`: 12 ms tap confirm, `[30,50,30]` ready alert, `[80,40,80]` error. Off if the user disables it |

## 6. Motion

Tokens: `--dur-fast` 160 ms, `--dur-base` 260 ms, `--dur-slow` 420 ms, `--ease-out` `cubic-bezier(.22,1,.36,1)`, `--spring` (one light overshoot).

| Moment | Motion |
|---|---|
| Screen change | View Transition: the old screen slides and blurs out (200 ms), the new one slides in from the side it came from and sharpens (380 ms). Deeper = from the right, back = from the left, tabs = cross-fade with a slight scale. Header and bottom menu stay still |
| Lists | Cards rise in with a short stagger. Rows that change place glide there (`useListMotion`) |
| Press | Springy scale on buttons, tiles and tabs. The active-tab pill slides |
| Sheets, dialogs, toasts | Slide or scale in with a short blur. Sheets can be dragged down to close |
| Numbers | Totals count up. Quantities roll up or down |
| Kitchen | New ticket pulses blue, late ticket pulses amber |
| Photos | Fade from blurred to sharp when loaded |

Blur is animated only for these short one-off moments, never on scrolling content. `prefers-reduced-motion: reduce` switches all of it off. Phones without View Transitions simply change screen.

## 7. Accessibility & low-literacy support

| Area | Requirement |
|---|---|
| Contrast | WCAG 2.2 AA: 4.5:1 text, 3:1 large text/icons/borders of controls, including on glass |
| Targets | ≥ 48 px. Primary ≥ 56. Kitchen ≥ 64. ≥ 8 px spacing between adjacent targets |
| Status | Colour + icon + text + shape (filled vs outlined) |
| Screen readers | Semantic HTML, Radix primitives, `aria-live` for toasts/alerts, `lang` on bilingual spans, descriptive labels for steppers ("Burger quantity 2, increase") |
| Focus | Visible ring (`--focus-ring`) on keyboard/AT focus |
| Text scaling | Layout survives 130 % system font scaling. Labels wrap, never clip |
| Low literacy | Familiar symbols, consistent positions, food photos in menus, status illustrations |
| First-use guidance | 3–4 coach marks per role on first login (not built) |

There is no sound or speech anywhere in the app (D-66).

## 8. Screen templates

| Template | Structure | Used by |
|---|---|---|
| **Operational list** | TopBar → (banner) → filter chips → grid/list → BottomNav | Waiter tables, owner tables, kitchen (no nav) |
| **Task flow step** | TopBar (back + step title) → content → BottomActionBar (one primary) | Order menu, review, bill, payment |
| **Success moment** | Centred illustration/check, title, subtitle, 2–3 stacked actions | Order sent, payment done, staff created |
| **Dashboard** | TopBar (restaurant + business date) → KPI grid (2 × 3 frost cards) → lists → quick actions → BottomNav | Owner, admin |
| **Detail** | TopBar → header card → sections → contextual actions | Bill detail, staff detail, restaurant detail |
| **Form** | TopBar → grouped fields → BottomActionBar (Save) | Menu item, staff, settings, restaurant |

## 9. Digital menu templates

All five templates consume the **same** `get_public_menu` JSON and share structural components (`public-menu/shared/`): header, sticky category nav, item detail sheet, language toggle, unavailable badge and footer ("Powered by Restaurant OS"). Templates differ only in tokens, layout and decoration. Each is a separate lazy chunk ≤ 25 KB gz, and template fonts are loaded only by that template.

| Key | Design | Inspired by | Look |
|---|---|---|---|
| `modern_cards` (default) | **Food App** | Delivery apps | Bright cover, round category photos, popular dishes in a carousel, photo cards with price |
| `classic` | **Classic Bistro** | Printed bistro menus | Ivory paper with a double frame, serif headings, dotted lines from dish to price |
| `bengali_heritage` | **Nokshi Bangla** | Nakshi kantha and alpona | Red, yellow and green on cream, running-stitch borders, flowers, ribbon headings, Bangla first |
| `premium_dark` | **Black & Gold** | Fine-dining menus | Black ground, thin gold frame, wide spacing, small photos |
| `minimal` | **Café** | Coffee-shop boards | Large pastel blocks, one per category, bold type, compact rows, quick to scan |

The preview pictures in `public/menu-previews/` are made from the real templates: `npm run build`, `npm run menu:previews`, build again. (D-70)

**Shared public menu behaviour**

- Header: logo, display name (bn/en), tagline, address (tap → maps), contact (tap → call).
- Category nav: horizontal sticky chips with scroll-spy. Tapping scrolls smoothly (instant in reduced motion).
- Item: names (bn primary when the language is বাংলা, otherwise en primary, the other as subtitle if present), price, description (2-line clamp, full text in the sheet), availability badge.
- Unavailable: greyed + "এখন নেই / Not available" (hidden entirely if the owner turned off showing unavailable items).
- Language toggle: `বাংলা | EN`, remembered in `localStorage`.
- Preview mode: `?template=<key>` renders that template with a top ribbon "প্রিভিউ / Preview".
- Images: `<img loading="lazy" decoding="async" width height>` with `srcset` 320w/960w WebP. First two images eager for LCP. Blurred-colour placeholder from the dominant colour stored in the item (optional).
- Performance targets: JS ≤ 70 KB gz total, one API call, LCP < 2.5 s on 4G, CLS < 0.05.
- Accessibility: same contrast rules. Prices are read as "দাম ২৫০ টাকা" via `aria-label`.
