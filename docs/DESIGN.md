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

## Tokens (shared by web + desktop app — use these exact values)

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

Type: **Inter** (web via next/font; app: bundled or system fallback `Segoe UI Variable, Segoe UI, system-ui`).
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

Window title "Printbox", min size 1100×700, app icon = logo mark.

**Setup wizard**: centred card with a step progress bar (1 of 6), big friendly headings, one decision per step,
back/next, inline validation, the QR poster preview rendered live inside the last step. Finish screen:
"You're live! Students can now scan your QR."

**Main screen** (one screen, three zones):
- **Top bar**: logo + shop name, big status switch — segmented `Open | Pause | Closed` with colour (green/amber/
  grey) and a sub-line ("Students can send files" / "New orders paused" / "Students can't send files"),
  connection indicator (dot: Connected / Reconnecting…), sound toggle, Poster, Settings.
- **Today strip**: 4 stat tiles — Waiting, Printing, Ready to collect, Today's earnings (₹ of done jobs today;
  compute client-side from jobs seen this session if no API — or add `GET /api/merchant/summary` to web
  returning `{ todayDoneCount, todayEarningsP, todayPaidP }`, Asia/Kolkata day).
- **Queue**: tabs/filters `All · Waiting · Printing · Ready` with counts. Each job is a **card row**: huge token
  (A-17), name + note (note highlighted as a speech bubble), file chips (name · pages · range), settings chips
  (2 copies · B&W · Both sides), price + payment pill (Paid / Pay at counter / UPI pending), age ("2 min ago"),
  and ONE primary action that follows the job's lifecycle: **Print** → (printing spinner) → **Mark ready** →
  **Done**. Secondary actions in a "⋯" menu: Preview, Mark paid, Print again, Block (confirm dialog).
  Page-mismatch shows an amber callout on the card: "Browser counted 24 pages, file has 26 — check before printing"
  with "Print anyway".
- New job: card slides in at the top with a highlight that fades, chime (pleasant two-tone, not a harsh beep),
  window title badge "(2) Printbox", and Windows taskbar flash if the window is unfocused (if feasible).
- **Toasts** (bottom-right) replace banners for results: "Sent A-17 to HP LaserJet", "A-17 marked done · file
  deleted", errors with "Retry".
- **Empty state**: illustration-free but warm: big logo mark, "No orders yet", "Students scan your QR to send
  files" + "Show poster" button.
- Keyboard: `P` print selected, `R` ready, `D` done, ↑/↓ select, `Space` preview.

**Poster**: A4, print-ready, beautiful: Printbox mark, shop name large, big QR with rounded frame, three-step
"Scan → Upload → Collect" icons, prices table, small "Files are deleted automatically after printing".
Rendered as HTML with print CSS (`@page A4`, no browser margins hint) and opened in the browser to print.

**Settings**: same forms as the wizard in a tidy two-column page; save shows a toast.
