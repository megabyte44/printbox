# Printbox — Design & Product Brief

Product name: **Printbox**. Tagline: *Scan. Send. Collect.*
Direction: **clean & calm** — lots of white space, one strong accent, soft shadows, smooth (never slow) motion.
Feels like a modern payments app. It must be obvious for a first-time student on a cheap Android phone and for a
busy, non-technical shop owner. "Wow" comes from polish and speed, not decoration.

## Principles

1. **One obvious next step** on every screen. Primary action always visible (sticky on mobile).
2. **Never make people think about format**: prices, pages, wait time, status are spelled out in plain words.
3. **Instant feedback**: every tap responds in < 100 ms (pressed state, optimistic UI, skeletons — never blank screens).
4. **Forgiving**: undo/confirm on destructive actions, inputs remembered, errors say what to do next.
5. **Readable at a counter**: high contrast, large hit targets (≥ 44 px), no grey-on-grey.

## Tokens (website — use these exact values; the shop app has its own Windows-native tokens below)

Colour (light):
```
--bg:        #F6F7F9   page background
--surface:   #FFFFFF   cards
--surface-2: #F1F3F6   inputs, segmented control track
--border:    #E3E6EB
--text:      #0F172A   primary text
--text-2:    #475569   secondary
--text-3:    #94A3B8   hints/placeholders
--accent:    #4F46E5   indigo — primary buttons, focus, selected
--accent-2:  #EEF2FF   accent tint backgrounds
--accent-ink:#FFFFFF
--success:   #16A34A  --success-bg: #ECFDF3
--warning:   #D97706  --warning-bg: #FFFBEB
--danger:    #DC2626  --danger-bg:  #FEF2F2
--info:      #0284C7  --info-bg:    #F0F9FF
```
Dark mode (web: `prefers-color-scheme`; app: follows OS where feasible, else a toggle):
```
--bg #0B0F17  --surface #121826  --surface-2 #1A2233  --border #263042
--text #E8ECF3 --text-2 #A3AEC2 --text-3 #6B778C --accent #818CF8 --accent-2 #1E1B4B
```
Status colours (used everywhere for job status):
`queued` = info, `printing` = accent, `ready` = success, `done` = text-3, `expired`/`blocked` = danger.

Type: **Inter** (web via next/font). The shop app uses the Windows system font instead (see Shop app).
Scale: 12 / 14 / 16 (body) / 18 / 22 / 28 / 40 / 64 (token display). Weights 400/500/600/700.
Tabular numbers (`font-variant-numeric: tabular-nums`) for prices, pages, tokens.

Radius: 8 (inputs), 12 (buttons), 16 (cards), 999 (pills). Spacing: 4-px grid (4, 8, 12, 16, 24, 32, 48).
Shadow: `0 1px 2px rgba(15,23,42,.06), 0 4px 16px rgba(15,23,42,.06)`; raised: `0 8px 32px rgba(15,23,42,.12)`.
Motion: 150 ms (press/hover), 220 ms (enter/exit, `cubic-bezier(.2,.8,.2,1)`), honour `prefers-reduced-motion`.

Logo: a rounded-square "box" mark in accent with a small paper sheet rising out of it + wordmark "Printbox"
(600 weight). Provide as inline SVG; same mark is the favicon and app icon.

Copy tone: short, friendly, plain English. "You're #3 in line", "Ready to collect!", "Shop is closed right now —
it opens when the owner turns on Printbox." Money: `₹72` / `₹72.50`. Tokens shown as big `A-17`.

## Student site (mobile-first, works great on desktop too)

Shop page `/s/{slug}` — single page, three calm sections, sticky bottom bar:
- **Header card**: Printbox mark (small), shop name, live status pill with pulsing dot (Open / Paused / Closed),
  "3 ahead of you · ~6 min" (wait estimate = queueLength × 2 min, label as approximate), collapsible price list.
- **Files**: big dashed drop zone ("Tap to add PDFs" / drag-drop on desktop). Each file becomes a card with a real
  **first-page thumbnail** (pdf.js render), name, page count, size, remove button, per-file page-range control:
  "All pages" chip vs "Choose pages" → input with live validation + friendly error ("Pages go from 1 to 24").
  Upload progress shown on the card itself (ring/bar) during sending.
- **Options**: copies stepper (−/+), segmented controls "Black & white | Colour", "One side | Both sides",
  each showing its per-page price. Name (remembered on device) + optional note to shop with quick chips
  ("Staple", "Spiral bind", "Urgent").
- **Sticky bottom bar**: "48 pages · ₹72" (animated number change) + primary button "Send to shop →".
  Disabled state explains why ("Add a PDF to continue").
- **Sending** state: overall progress, survives network drops (show "Connection lost — resuming…").
- **Success**: full-screen moment — check animation, giant token `A-17`, "Show this at the counter",
  buttons: "Track status" (primary), "Copy link", "Share". Subtle confetti burst (reduced-motion safe).
- **Closed/paused**: whole page stays informative (prices visible) but upload area replaced by a calm empty state.
- Prepay shops: review step shows "Pay ₹72 with UPI" opening the upi:// link, with "I've paid" note that the shop
  will confirm.

Status page `/status/{key}`:
- Big token, shop name, vertical timeline Queued → Printing → Ready to collect (current step animated).
- Position in queue, price + payment state, order summary (files, pages, settings).
- When it becomes Ready: page celebrates (colour change + check), tab title "✅ Ready — A-17", vibrate, and a
  browser notification if the student tapped "Notify me" (Notification API permission asked only on tap).
- "My orders on this phone": recent orders remembered in localStorage with links (no account).

Landing `/`: short, beautiful explanation for shop owners and students (hero, 3 steps, "Get Printbox for your
shop" CTA, FAQ on privacy: files auto-delete). No fake testimonials/stats.

Polish checklist: skeleton loaders, focus rings, aria labels, keyboard support, 404/expired pages designed,
`<title>`/meta/OG tags, favicon + manifest (PWA-installable status page), no layout shift, Lighthouse ≥ 95
mobile for performance + accessibility.

## Shop app (Dioxus desktop, Windows)

Window title "Printbox", min size 1100×700, app icon = logo mark. Renders in WebView2 (Chromium).

### Direction: a native Windows 11 tool for a print counter

The shop app must feel like it belongs on Windows 11, not like a web dashboard in a window. The website keeps
its own look (Inter, cards); the app follows the platform. What to avoid, because it reads as generated:
warm beige backgrounds, every area in a rounded bordered card, cards inside cards, display fonts like Space
Grotesk, UPPERCASE letter-spaced labels ("STEP 1 OF 3"), counts painted in the accent colour next to headings,
rows of identical outlined boxes in the top bar, an outlined button plus a "⋯" box repeated on every row,
three competing button styles, decorative progress bars, wordy helper text.

Principles: one queue, clear hierarchy, quiet chrome. The order list is the product; everything else steps
back. Colour carries meaning only (accent = the next action or selection; green/amber/red = state).
Numbers (tokens, prices, pages) are tabular and line up.

### Tokens (app only; `merchant/src/ui/style.css`)

Type: system UI font. `font-family: "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui,
sans-serif;` titles use `"Segoe UI Variable Display"` first. No bundled UI fonts. Monospace (activation code,
page ranges if needed): `"Cascadia Mono", Consolas, ui-monospace, monospace`.
Scale (Windows type ramp): caption 12/16, body 14/20, body-strong 14/20 600, subtitle 20/28 600,
title 28/36 600, display 40/52 600. Tabular numerals for tokens, prices, pages, counts.

Light: `--bg #F3F3F3` (window base), `--layer #F9F9F9` (side pane, status bar), `--surface #FFFFFF` (list,
dialogs, inputs), `--fill-subtle-hover rgba(0,0,0,.037)`, `--fill-subtle-press rgba(0,0,0,.024)`,
`--stroke rgba(0,0,0,.0578)` (surfaces), `--stroke-control #E5E5E5` with `--stroke-control-strong #CCCCCC`
(button bottom edge, inputs), `--divider rgba(0,0,0,.08)`, `--text #1A1A1A`, `--text-2 #5F5F5F`,
`--text-3 #8A8A8A`, `--accent #4F46E5`, `--accent-hover #4338CA`, `--accent-press #3730A3`,
`--accent-tint #EEF0FE` (selected row), `--accent-ink #FFFFFF`, `--success #0F7B0F` / `--success-bg #DFF6DD`,
`--caution #9D5D00` / `--caution-bg #FFF4CE`, `--critical #C42B1C` / `--critical-bg #FDE7E9`,
`--info-bg #F2F2F2`.
Dark (prefers-color-scheme): `--bg #202020`, `--layer #272727`, `--surface #2B2B2B`,
`--fill-subtle-hover rgba(255,255,255,.06)`, `--stroke rgba(255,255,255,.08)`, `--stroke-control #3A3A3A`,
`--divider rgba(255,255,255,.08)`, `--text #FFFFFF`, `--text-2 #C5C5C5`, `--text-3 #9A9A9A`,
`--accent #8B8CF6`, `--accent-hover #A3A4F8`, `--accent-tint #34345A`, `--accent-ink #111111`,
`--success #6CCB5F` / `--success-bg #393D1B`, `--caution #FCE100` text on `--caution-bg #433519`,
`--critical #FF99A4` / `--critical-bg #442726`.
Radius: 4 controls (buttons, inputs, toggles' track is pill), 8 surfaces (dialogs, flyouts, panes' inner
blocks). Spacing on a 4 px grid. Elevation: flyouts/dialogs `0 8px 16px rgba(0,0,0,.14)`, dialogs
`0 32px 64px rgba(0,0,0,.19), 0 2px 21px rgba(0,0,0,.15)`; nothing else has a shadow.
Motion: 83–167 ms fades for hover/press, 250 ms `cubic-bezier(0,0,0,1)` for flyouts/dialog enter, new-row
highlight = accent-tint background fading out over 1.5 s. No bouncing, no sliding lists, honour
`prefers-reduced-motion`.

Controls (Fluent-style, built in CSS): standard button 32 px high, 4 px radius, `--surface` fill, 1 px
`--stroke-control` border with a slightly darker bottom edge, 14 px 400 text; accent button = accent fill,
no border; subtle button = transparent until hover; icon buttons 32×32 subtle. Toggle switch 40×20.
Inputs 32 px, 4 px radius, bottom border turns accent (2 px) on focus. Focus ring: 2 px `--text` outer +
1 px inner white (keyboard focus only, `:focus-visible`). Icons: inline SVG, 16 px, 1.5 px stroke,
`currentColor`, one consistent set.

### Main screen layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [mark] Shop name                    Auto print [o ]  ● Accepting orders ▾  ⊞ Poster  ⚙ │  command bar 48px
├───────────────────────────────────────────────────┬──────────────────────────┤
│ (InfoBar when offline / paused / closed / Drive)   │                          │
│ Needs attention · 1                                │   Side pane 340px        │
│ ▌A-13  Vikram · Resume_final_v3.pdf      [Try again] │   (selected order       │
│        Printer not responding — check paper   Dismiss│    details, or Today)   │
│ Printing · 1                                       │                          │
│  A-15  Divya  Lab record – Exp 5.pdf · 12 pages  ₹36 [Printed — ready]       │
│  ──────────── progress ─────────                   │                          │
│ To print · 5            3 can print now [Print 3]  │                          │
│  A-17  Priya · 2 min                         ₹72  [Print]                    │
│        DBMS Unit 3 notes.pdf · pages 1–24 of 42 · 2 copies · B&W · Both sides│
│ Done today · 6                                     │                          │
│  A-10  Meera   DBMS Unit 3 notes.pdf …   ₹31.50  50 min ago  Collected       │
├───────────────────────────────────────────────────┴──────────────────────────┤
│ ● Live · HP LaserJet Pro M404dn              P Print  R Ready  D Hand over  ↑↓ Select │ status bar 28px
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Command bar** (48 px, `--bg`, no bottom card): mark 24 px + shop name (body-strong 14). Right side, all
  quiet: "Auto print" label + toggle; shop status as one dropdown button with a coloured dot (green
  Accepting orders / amber Paused / grey Closed); "QR poster" subtle button with icon; Settings icon button.
  No bordered boxes except the status dropdown (standard button). Today's total is NOT here.
- **Queue pane** (left, flexible): a single `--surface` list with a 1 px `--stroke` and 8 px radius, filling
  the height, scrolling inside. Groups in this order, each only when non-empty except To print:
  Needs attention (failed prints), Printing, To print, Done today (the `recent` list). Group header: 32 px,
  caption-strong 12/600 sentence case in `--text-2` with the count in `--text-3` ("To print · 5"), a hairline
  divider; To print's header carries the batch action on the right: "3 can print now" caption + small accent
  button "Print 3" (keeps today's rule: orders with a note or page mismatch are excluded).
- **Rows** (64 px two-line; Done today rows 40 px single-line, muted): columns token (72 px, subtitle-ish
  18/600 tabular) · details (line 1: name body-strong + age caption `--text-3`; line 2: files summary and print
  options in `--text-2`, e.g. "DBMS Unit 3 notes.pdf · pages 1–24 of 42 · 2 copies · B&W · Both sides";
  multi-file orders "2 files · 3 pages"; "Colour" shown as a small tag so it stands out from B&W) · price
  (right-aligned, body-strong tabular; under it caption "Paid" in `--success` or "Pay at counter" `--text-3`) ·
  one action button (fixed 128 px column so they align): To print = standard "Print"; Printing = accent
  "Printed — ready"; Needs attention = accent "Try again" + subtle "Dismiss"; Done today ready-to-collect =
  standard "Hand over", collected = status text only. A note shows as a third line: note icon + the note in
  `--caution` ("Staple each set"); a page mismatch shows a caution tag "Page count differs". Hover = subtle
  fill; selected = `--accent-tint` fill + a 3×16 px accent pill on the left edge (Windows list selection).
  The "⋯" more-actions button appears only on hover/selection (and the same menu opens on right-click).
  Printing rows get a 2 px progress line along the bottom edge. Failed rows get a critical icon and the error
  in `--critical`.
- **Side pane** (340 px, `--layer`, left divider, own scroll): when an order is selected → details: token
  (title 28/600) + status tag, name and age, note callout (caution InfoBar style), page-mismatch InfoBar with
  explanation and "Print anyway", files list (name, pages, range), options grid (copies, colour, sides), price +
  payment, then actions: the primary action as a full-width accent/standard button, secondary actions as a
  list of subtle buttons with icons (Preview files, Print again, Problem…), "Block…" last in `--critical`.
  With nothing selected → "Today": total taken (display 40/600 tabular, with the existing show/hide toggle as an
  eye icon button) and "14 orders", then a small definition list: Waiting, Printing, Ready to collect;
  printer name; auto print state sentence; "Open QR poster" standard button.
- **InfoBars** (top of the queue pane, full width, 4 px radius, icon + bold title + message + action):
  offline (caution: "Can't reach Printbox right now" … "Retry now"), Drive problem (critical … "Fix now"),
  paused/closed (informational: "Shop is paused — students can't send new orders").
- **Status bar** (28 px, `--layer`, top divider, caption 12): left: connection dot + "Live" / "Connected" /
  "Reconnecting… Retry" and the printer name; right: keyboard hints as `kbd` + label pairs.
- **Empty queue**: inside the list, centred: 40 px line icon (paper tray), subtitle "No orders waiting",
  body `--text-2` "Students send files by scanning your QR poster.", standard button "Open QR poster".
- New order: row gets the fading accent-tint highlight, chime, window title badge "(2) Printbox".
- Keyboard: `P` print selected, `R` printed — ready, `D` hand over, ↑/↓ select, `Space` preview.

### Other surfaces

- **Menus/flyouts**: `--surface`, 8 px radius, flyout shadow, 4 px inner padding, 32 px items with 16 px
  icons, destructive item in `--critical`, separators as hairlines.
- **Dialogs** (ContentDialog): max-width 440, 8 px radius, dialog shadow, smoke backdrop `rgba(0,0,0,.3)`;
  body padding 24 with title 20/600 and body 14 `--text-2`; footer band 80 px tall in `--layer` with a top
  divider and two equal-width buttons right-aligned; destructive primary uses `--critical` fill.
- **Toasts**: bottom-right stack, 360 px, InfoBar look on `--surface` with flyout shadow, icon by severity,
  optional action button, auto-dismiss as today.
- **Setup wizard**: full window split: left 300 px `--layer` panel with the mark + "Set up Printbox" and a
  vertical step list (circle with number, check when done, current step bold with accent pill); right content
  area (max-width 520, top-aligned with generous top padding): title 28/600, description `--text-2`, the form,
  and a footer row with Back (standard) and the primary action (accent) aligned right. Activation code input:
  monospace 24 px, letter-spaced, 48 px tall. No card, no progress bar, no uppercase labels.
- **Settings** (Windows 11 Settings pattern): header row with a back icon button + "Settings" title 28/600;
  single column max-width 820; groups with a 14/600 group title; each setting is a 64 px+ row on `--surface`
  (1 px stroke, 4 px radius, 2 px gap between rows of a group): title + description on the left, control on
  the right (shop name input, printer dropdown, sound toggle); the prices group is one row with a compact
  2×2 grid; each group that needs saving has its Save button (standard; accent when there are unsaved changes
  if that is cheap to know) at the group's bottom right; "Your shop on the website" row with two buttons;
  Log out at the bottom as a critical-text button. Saving shows a toast.
- **Disconnected** (revoked key): centred content, no card: 40 px critical icon, title, body, accent button.

**Poster**: A4, print-ready, beautiful: Printbox mark, shop name large, big QR with rounded frame, three-step
"Scan → Upload → Collect" icons, prices table, small "Files are deleted automatically after printing".
Rendered as HTML with print CSS (`@page A4`, no browser margins hint) and opened in the browser to print.
