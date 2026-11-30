# UI / UX Design System

> Visual language, tokens, components and interaction rules for Restaurant OS.
> Inspiration: Apple's Liquid Glass (depth, translucency, soft light), adapted for busy restaurants, cheap Android phones, dim kitchens and users with limited literacy.

---

## 1. Design principles

| # | Principle | In practice |
|---|---|---|
| 1 | **Clarity beats decoration** | Glass appears on chrome and overlays only. Content sits on calm, high-contrast surfaces |
| 2 | **Recognize, don't read** | Icon + Bangla label + English helper on every important action. Status = colour + icon + text + shape |
| 3 | **Same place, every time** | Primary action always bottom, full width, in the thumb zone. Back always top-left. Destructive never next to primary |
| 4 | **One obvious next step** | Each screen has exactly one primary (filled) action |
| 5 | **Instant feedback** | Visual press state ≤ 80 ms. Haptic tick. Success/error is unmistakable and optionally spoken |
| 6 | **Type less** | Steppers, chips, keypads and presets instead of keyboards. Text input only for names, notes and descriptions |
| 7 | **Fast first** | Animations never block input and are shorter than 250 ms on operational screens. Lite mode on weak devices |
| 8 | **Forgiving** | Undo for kitchen taps, confirm for irreversible actions, idempotent retries, nothing lost on network blips |

## 2. Visual foundation

### 2.1 Colour tokens

All colours are CSS variables in `src/styles/tokens.css`, switched by `[data-theme]` and `[data-lite]` on `<html>`. Contrast ratios are against the paired foreground.

**Brand and neutrals (light theme)**

| Token | Value | Use |
|---|---|---|
| `--bg-base` | `#F3F5FA` | App background |
| `--bg-mesh` | radial blobs: `#1D4ED8` @ 10 %, `#0E7490` @ 8 %, `#F59E0B` @ 7 % | Soft ambient gradient behind content (static image-free CSS) |
| `--surface` | `rgba(255,255,255,0.90)` | Frost cards (no blur) |
| `--surface-solid` | `#FFFFFF` | Lite mode / fallback |
| `--glass-bg` | `rgba(255,255,255,0.72)` | Bars, sheets, dialogs (with blur) |
| `--glass-border` | `rgba(255,255,255,0.65)` | Hairline edge |
| `--glass-highlight` | `rgba(255,255,255,0.85)` | 1 px inner top highlight ("specular" edge) |
| `--border` | `#E4E7EC` | Dividers, inputs |
| `--text-1` | `#0B1220` | Primary text (≈ 18:1 on white) |
| `--text-2` | `#475467` | English helper labels, secondary (≈ 7.4:1) |
| `--text-3` | `#667085` | Captions, timestamps (≈ 4.8:1). Never for actions |
| `--brand` | `#1D4ED8` | Primary buttons, links, focus (white text 6.7:1) |
| `--brand-pressed` | `#1E40AF` | |
| `--focus-ring` | `0 0 0 3px rgba(29,78,216,.45)` | Keyboard/AT focus |

**Semantic status colours (light)**

| Token | Solid (white text) | Tint bg | Text on tint | Meaning |
|---|---|---|---|---|
| `--green` | `#15803D` (5.0:1) | `#DCFCE7` | `#14532D` | Available table, Ready order, Paid, success |
| `--red` | `#DC2626` (4.8:1) | `#FEE2E2` | `#7F1D1D` | Occupied table, destructive, error |
| `--amber` | `#B45309` (5.0:1) | `#FEF3C7` | `#78350F` | Preparing, partial payment, late warning |
| `--blue` | `#2563EB` (5.2:1) | `#DBEAFE` | `#1E3A8A` | New order, info |
| `--slate` | `#475467` (7.4:1) | `#F2F4F7` | `#1D2939` | Picked up, cancelled, neutral |
| `--violet` | `#6D28D9` (7.1:1) | `#EDE9FE` | `#4C1D95` | Due (বাকি) |
| `--chip-custom` | — | `#FDE68A` | `#422006` | Customization chips (kitchen + order) |

**Dark theme** (default for kitchen): `--bg-base #0B0F17`, `--surface rgba(22,28,40,.90)`, `--glass-bg rgba(17,22,32,.66)`, `--text-1 #F5F7FA`, `--text-2 #C2C9D6`, `--text-3 #98A2B3`. Status solids become bright fills with **dark text** for AA contrast: green `#22C55E` / text `#052E16`, amber `#F59E0B` / `#1F1300`, red `#F87171` / `#2A0606`, blue `#60A5FA` / `#0B1B3A`.

> Red = occupied (required by the brief) also means danger. They are told apart by **shape and icon**: occupied tables are filled tinted cards with a people icon, while destructive actions are outlined buttons with a warning icon and always open a confirm dialog.

### 2.2 Liquid-glass recipe

```css
/* Chrome only: top bar, bottom nav, sheets, dialogs, toasts, ready banner */
.glass {
  background: var(--glass-bg);
  -webkit-backdrop-filter: blur(20px) saturate(170%);
  backdrop-filter: blur(20px) saturate(170%);
  border: 1px solid var(--glass-border);
  box-shadow: inset 0 1px 0 var(--glass-highlight), var(--shadow-e2);
  background-image: linear-gradient(180deg, rgba(255,255,255,.28), rgba(255,255,255,0) 42%);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass { background: var(--surface-solid); }
}
@media (prefers-reduced-transparency: reduce) {
  .glass { backdrop-filter: none; -webkit-backdrop-filter: none; background: var(--surface-solid); }
}
:root[data-lite="true"] .glass {
  backdrop-filter: none; -webkit-backdrop-filter: none; background: var(--surface-solid);
}

/* Content cards: the frost look with no blur, cheap to render in long lists */
.frost-card {
  background: var(--surface);
  border: 1px solid rgba(255,255,255,.9);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.9), var(--shadow-e1);
  border-radius: var(--radius-lg);
}
```

**Rules**

1. Never stack more than one blurred layer at a time (e.g. sheet over bar: the bar loses blur while the sheet is open).
2. Never animate `backdrop-filter` or blur radius.
3. Text on glass uses `--text-1`/`--text-2` only, and glass opacity is never below 0.66 (light) / 0.60 (dark), so AA holds over any content.
4. **Lite mode** (D-20) turns on automatically when `navigator.deviceMemory <= 2` or `navigator.hardwareConcurrency <= 4`. It can be overridden in settings (Auto / On / Off). Lite mode means no blur, simplified shadows (one layer), no shimmer and motion durations × 0.6.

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

**Font stack:** `Inter, "Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", system-ui, sans-serif`. Inter has no Bengali glyphs, so the browser takes Latin characters and digits from Inter and Bangla from Noto Sans Bengali automatically. Fonts are self-hosted as variable WOFF2 subsets (Bengali + Latin ranges), `font-display: swap`, and preloaded on the login screen. Budget: ≤ 180 KB total font payload for the staff app.

Bangla is optically smaller than Latin at the same size. `[lang="bn"]` spans get `font-size: 1.05em` in mixed labels.

### 2.4 Spacing, radius, elevation, layout

| Token family | Values |
|---|---|
| Spacing (4-pt) | 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 |
| Screen padding | 16 phone, 24 tablet, 32 desktop |
| Radius | `xs 8` inputs-inner, `sm 12` chips-square, `md 16` buttons, `lg 20` cards, `xl 28` sheets/dialogs, `pill 999` chips/badges |
| Shadow e1 | `0 1px 2px rgba(16,24,40,.06), 0 6px 16px rgba(16,24,40,.06)` |
| Shadow e2 | `0 2px 6px rgba(16,24,40,.08), 0 12px 28px rgba(16,24,40,.10)` |
| Shadow e3 | `0 8px 24px rgba(16,24,40,.14), 0 24px 64px rgba(16,24,40,.18)` |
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
4. Numbers use the user's numeral style (Latin default, Bangla optional). Money: `৳ 1,25,000` via `Intl.NumberFormat('en-IN')`. Bangla digits via `bn-BD` digits.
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
| **BottomActionBar** | Glass, sticky bottom, 16 px padding + safe area. Holds 1 primary (full width) or 1 primary + 1 neutral (60/40). Replaces bottom nav on sub-screens |
| **BottomNav** | Glass, 64 px + safe area. 4–5 items, icon (fill when active) + Bangla label (+ English in `bn_en` as 11 px second line). Badge for counts |
| **TopBar** | Glass, 56 px. Back (left), title (Bangla + helper), one contextual action (right, labelled). Shows the offline dot |
| **TableTile** | 150 × 120 min. Available: frost card, 2 px green border, check badge, "খালি / Available". Occupied: red tint fill, 2 px red border, people icon, "ব্যস্ত / Occupied", elapsed time, order count, kitchen progress dots (amber = preparing, green = ready). Ready badge pulses once on arrival |
| **OrderCard** | Order number, creator avatar + name, StatusBadge, item list (qty × name, chips), time. Tap → detail/actions |
| **KitchenTicket** | Dark frost, 2 px status border. Header: `#101` + **টেবিল 04** (32 px) + elapsed timer. Lines 22 px, customization chips (`--chip-custom`), note in a callout. One `xl` action at the bottom. Changed lines: strikethrough + amber "পরিবর্তন" pill. Late: amber pulsing border (static in reduced motion) |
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
| **MoneyText** | `৳` + tabular digits, numeral-style aware. Size variants. Negative/removed shown with strikethrough rather than minus colour only |
| **StatusBadge** | Pill: icon + Bangla (+ English in `bn_en`). Colours per §2.1. Never colour alone |
| **AdjustSheet** | Line name, original qty, down-only stepper, reason ChipGroup (required), stage badge, conditional PinPad, save |
| **PaymentOptionCard** | Large selectable card (≥ 88 px) for Fully Paid / Partial / Due with icon, label, one-line explanation |
| **ReceiptView** | Paper-white card (also in dark theme), monospace-free, prints via `print.css` at 58/80 mm |
| **EmptyState** | Illustration (SVG, ≤ 6 KB), title, one-line hint, one action |
| **Skeleton** | Shimmer blocks shown only after 300 ms of loading (avoids flashes). No shimmer in Lite/reduced motion |
| **OfflineBanner** | Amber glass strip: "ইন্টারনেট নেই — দেখছেন শেষ তথ্য / No internet — showing last data" |
| **AudioHelpButton** | Speaker icon + "শুনুন / Listen" label in the TopBar overflow. Plays the screen's description |

### 4.3 Forms

- Inputs 56 px tall, r 16, label above (bilingual), helper/error below with icon.
- Phone input: fixed `+880` prefix block, `inputmode="numeric"`, auto-format `1712-345678`.
- Password input: show/hide eye (labelled "দেখান / Show"), toggle `123` keypad.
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
| Realtime updates | Changes animate in place (colour crossfade, item slide), plus a sound for actionable events only (new order, ready, changed) |
| Optimistic UI | Kitchen status changes and availability toggles only. Never money |
| Undo | Kitchen status changes (15 s snackbar) |
| Back navigation | Hardware back works everywhere. Unsaved carts/drafts persist (Zustand) so back never loses an order in progress |
| Sound | Unlocked on the first user interaction (browser autoplay policy). "শব্দ চালু / Sound on" indicator in the kitchen |
| Haptics | `navigator.vibrate`: 12 ms tap confirm, `[30,50,30]` ready alert, `[80,40,80]` error. Off if the user disables it |

## 6. Motion

| Token | Value |
|---|---|
| `--dur-instant` | 80 ms (press) |
| `--dur-fast` | 140 ms (fades, chips) |
| `--dur-base` | 200 ms (cards, banners, page transitions) |
| `--dur-slow` | 320 ms (sheets, success moments) |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` |
| Sheet spring | stiffness 420, damping 36 (Motion) |

| Animation | Spec | Reduced motion / Lite |
|---|---|---|
| Page transition | View Transitions API: fade + 8 px slide, 180 ms | Instant / fade only |
| Card entrance | First load only: fade + 6 px rise, 30 ms stagger, max 6 items | None |
| Button press | Scale 0.97, 80 ms | Colour change only |
| Table status change | Fill crossfade 300 ms + one soft scale pulse | Crossfade only |
| Kitchen ticket move | Layout animation 220 ms between columns | Instant |
| Ready banner / notifications | Slide down 220 ms spring. Exit 160 ms | Fade |
| Success check | Stroke draw 400 ms + scale 0.9 → 1 | Static check |
| Skeleton shimmer | 1.2 s linear loop | Static blocks |

**Performance rules:** animate only `transform` and `opacity`. No animation on scroll containers. No blur animation. `content-visibility: auto` on long lists. Respect `prefers-reduced-motion: reduce` globally (tokens collapse to 0–1 ms except fades ≤ 120 ms).

## 7. Accessibility & low-literacy support

| Area | Requirement |
|---|---|
| Contrast | WCAG 2.2 AA: 4.5:1 text, 3:1 large text/icons/borders of controls, including on glass |
| Targets | ≥ 48 px. Primary ≥ 56. Kitchen ≥ 64. ≥ 8 px spacing between adjacent targets |
| Status | Colour + icon + text + shape (filled vs outlined) |
| Screen readers | Semantic HTML, Radix primitives, `aria-live` for toasts/alerts, `lang` on bilingual spans, descriptive labels for steppers ("Burger quantity 2, increase") |
| Focus | Visible ring (`--focus-ring`) on keyboard/AT focus |
| Text scaling | Layout survives 130 % system font scaling. Labels wrap, never clip |
| Low literacy | Familiar symbols, consistent positions, food photos in menus, spoken confirmations (optional), first-use coach marks, status illustrations |
| Audio assistance | `speechSynthesis` with a `bn-BD`/`bn-IN` voice if present (checked at runtime). Speaks key confirmations ("অর্ডার পাঠানো হয়েছে", "টেবিল চার খালি হয়েছে") and new kitchen orders. Falls back to earcons. Optional pre-recorded clips are planned for phase 8 |
| First-use guidance | 3–4 coach marks per role on first login (spotlight + bilingual text + "শুনুন / Listen"), skippable and replayable from More → Help |

**Earcons** (`public/sounds/`, ≤ 20 KB each, normalized loudness): `new-order` (bright two-tone), `ready` (three rising notes), `changed` (single ping), `success` (soft ding), `error` (low double buzz).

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

| # | Template | Mood | Palette | Typography | Layout | Imagery |
|---|---|---|---|---|---|---|
| 1 | **Classic Restaurant** (`classic`) | Elegant, traditional, printed-menu feel | Ivory `#FBF8F1`, ink `#1F1A17`, burgundy `#7A1F2B`, gold rule `#B08D57` | Serif display (e.g. *Playfair Display*) + *Noto Serif Bengali*. Body *Inter* | Single column, centred category titles with ornament rules, name ……… price dotted leaders, descriptions in italic | Optional small round thumbnails |
| 2 | **Modern Cards** (`modern_cards`, default) | Vibrant, appetizing, photo-led | White cards on `#F5F6F8`, accent `#F97316`, text `#111827` | *Inter* + *Noto Sans Bengali* | Sticky category chips. 2-column card grid (1 column < 360 px). 4:3 photo, name, price pill | Photo-first. Placeholder pattern when no image |
| 3 | **Minimal Menu** (`minimal`) | Fast, clean, text-first | White, `#111` text, single accent `#2563EB` | *Inter* + *Noto Sans Bengali* | Compact list rows, prices right-aligned, search field on top. Images hidden by default (tap to view) | Minimal. Lowest data usage |
| 4 | **Premium Dark** (`premium_dark`) | Luxurious, evening dining | `#0E0E10` background, `#1A1A1E` cards, gold `#C9A45C`, ivory text `#F3EEE3` | Thin serif display (e.g. *Cormorant Garamond*) + *Noto Serif Bengali* | Full-bleed cover hero with logo. Rows with 64 px thumbnails. Gold hairline dividers. Generous spacing | Moody photography. Subtle vignette |
| 5 | **Bengali Heritage** (`bengali_heritage`) | Warm Bangladeshi character, modern execution | Cream `#FAF3E3`, terracotta `#B5502F`, deep green `#1F5135`, mustard `#D9A21B` | *Noto Serif Bengali* headings (Bangla-first names), *Inter* body | Categories framed by a light inline-SVG nakshi kantha-inspired running-stitch border (≤ 4 KB). Alpona-inspired corner motif on the header. Cards with soft paper texture via CSS gradients (no image files) | Photos in rounded frames with thin terracotta border |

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
