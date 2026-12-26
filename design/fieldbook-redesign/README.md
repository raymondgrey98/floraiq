# Handoff: FloraIQ "Living Field Book" Redesign

## Overview
A full visual redesign of FloraIQ from the current dark zinc/emerald theme into a **warm, premium consumer nature app** — "a naturalist's field book that came alive." Camera-first, emotionally engaging, zero technical UI. Covers the visual language plus 6 core screens: camera home, scanning state, species result, nature book (journal), living map, and field-guide chat.

Target codebase: `raymondgrey98/floraiq` — React 19 + Vite 7 + Tailwind v4 + shadcn/ui + wouter + Capacitor (Android).

## About the Design Files
`FloraIQ Redesign.dc.html` in this bundle is a **design reference created in HTML** — a prototype canvas showing intended look and behavior, NOT production code to copy directly. The task is to **recreate these designs in the existing FloraIQ React/Tailwind codebase** using its established patterns (Tailwind v4 `@theme` tokens in `client/src/index.css`, shadcn components in `client/src/components/ui/`, framer-motion which is already a dependency via ScanOverlay).

Section `#t2` (top of the file) is the approved direction. Section `#t1` (bottom) is a parked dark/enterprise pass — ignore it for implementation.

## Fidelity
**High-fidelity.** Colors, typography, spacing, radii, and copy are final. Recreate pixel-perfectly. Image areas are striped placeholders — in the app they are live camera feed / user photos / species imagery.

## Design Tokens

Replace the current dark theme in `client/src/index.css` `:root` with:

### Colors
| Token | Value | Use |
|---|---|---|
| `--background` (paper) | `#F5F1E6` | app background |
| linen | `#ECE6D4` | alt surface, map base `#E9E4D2` |
| `--card` | `#FDFBF4` | cards, sheets, chat bubbles (assistant) |
| `--primary` (forest ink) | `#22372B` | headings, primary text |
| primary button bg | `#2A4536` | filled buttons, user chat bubble, streak card |
| `--primary-foreground` | `#F5F1E6` | text on forest |
| moss | `#5F7D5A` | latin names, positive accents, markers |
| sunlight | `#E8B04B` | shutter, rare-find, focus rings, particles |
| terracotta | `#C06B3E` | shutter gradient end, warm markers |
| body text | `#4A5548` | paragraphs |
| muted | `#8A8471` | captions, secondary |
| border | `rgba(34,55,43,.10)` (cards) / `rgba(34,55,43,.14–.16)` (inputs/buttons) |
| moss chip | bg `rgba(95,125,90,.14)`, text `#4A6B45` |
| sunlight chip | bg `rgba(232,176,75,.2)`, text `#9A6B1F` |

Camera/dark-scene chrome: gradient `linear-gradient(175deg,#3D5240,#2C3F31 45%,#1F2E24)`; glass pills over camera = `rgba(245,241,230,.12–.14)` + `backdrop-blur(10–14px)`. **Blur rule: only over live camera or map imagery. Never on cards, nav, or plain surfaces.**

### Typography
- **Newsreader** (Google Fonts, optical size axis) — species names, greetings, section headings. Weight 500. Italic for all Latin names.
- **Instrument Sans** — all UI: buttons, facts, captions, chat body.
- Scale: display 32–34/500 serif (letter-spacing −0.01em) · screen title 21–24/500 serif · body 14/400 sans (line-height 1.5–1.55) · fact title 14/600 sans · caption 11.5–12.5 sans · latin 12–16 italic serif.
- Replace any mono/technical type in user-facing screens.

### Spacing & radius
- 8pt grid (4 for micro). Screen gutter 20–24px.
- Radius: cards 18–20px · photo tiles 14px · buttons & inputs & chips fully rounded (`rounded-full`) · bottom sheet 28px top.
- Buttons: primary 52–54px tall, pill, bg `#2A4536`, shadow `0 4px 14px rgba(42,69,54,.25)`. Secondary: pill, `#FDFBF4` bg, 1.5px border `rgba(34,55,43,.16)`.

### Voice
- Confidence as language, not numbers: "Almost certain", "Pretty sure", "My best guess".
- Facts in human words: "Loved by bees", "Not for eating — admire, don't taste".
- Latin names always present but subordinate, italic serif, muted color.

## Screens / Views

### 1. Camera Home (`client/src/pages/Camera.tsx` — becomes the `/` route)
- **App opens directly here.** No home menu screen.
- Full-bleed live camera. Chrome over it only.
- Top: serif greeting ("Golden hour, {name}") + caption "3 species found near you today" + 40px round avatar (glass).
- Center: breathing focus ring — 190px circle, inner ring `rgba(245,241,230,.85)` 2px scaling 1→1.06 over 3s ease-in-out infinite; two outer sunlight rings (`rgba(232,176,75,.7)`) expanding scale .8→1.7 with fade, 3s, second delayed 1.5s. Caption below: "Point at anything living".
- Above shutter: "recent discovery" glass card (rgba(31,46,36,.55), blur 14px, radius 18px): 44px thumb + "Yesterday you met a Robin" + italic latin + chevron. Tapping opens that species.
- Shutter row: Library (46px, radius 16) — shutter (84px white ring, 66px inner `radial-gradient(circle at 35% 30%, #E8B04B, #C06B3E)`, outer breathing sunlight ring) — My book (46px round glass with italic serif "b").
- Modes (Plant/Bird/etc.) auto-detect; no mode chips in this direction.

### 2. Scanning State (replaces `ScanOverlay.tsx` visuals)
- On capture: photo blurs softly + darkens (gradient `#33473A→#25352B→#1C291F` overlay), NO spinner/laser/brackets.
- Center 220px area: soft radial sunlight glow breathing (2.6s), 4–6 tiny particles (4–9px dots, sunlight `#E8B04B` and paper white) drifting ±6px with rotate ±2°, 3.8–5s staggered; one leaf-shaped particle (border-radius `99px 99px 99px 2px`, rotated 45°); one expanding ring pulse.
- Copy: serif 24px "Reading the leaves…" + caption "Comparing with 450,000 living things". Vary the serif line by mode ("Listening to the wings…", etc.).
- Cancel: glass pill bottom center.
- Keep existing ScanStatus state machine (idle/scanning/success/error); restyle success as the result reveal (below), error as gentle copy — "I couldn't quite see it — try a little closer" — never a red X.

### 3. Species Result (`PlantResult.tsx` → full screen, not modal)
- Hero photo 340px, back + share as 38px glass circles, gallery page dots (active = 18px pill, paper white), bottom fade into paper bg.
- Title block: serif 34px common name, italic moss latin below. Right: "Almost certain" moss chip (32px pill).
- "Why I think this" card (`#FDFBF4`, radius 18): 30px forest circle with sunlight leaf glyph + 1–2 sentences of human reasoning.
- 3–6 friendly facts max, as list rows (13px vertical padding, hairline dividers `rgba(34,55,43,.08)`): 34px tinted icon square (sunlight/moss/terracotta at ~15% alpha) + bold fact + muted subline.
- Footer actions: primary pill "Save to my book" (flex-1) + 54px round secondary with italic serif "?" → opens chat with context.
- Reveal animation: card slides up 24px + fades over ~450ms spring; facts stagger in 60ms apart ("organic unfolding").

### 4. My Nature Book (journal/history)
- Header: serif 32px "My Nature Book" + "47 living things met since April".
- Streak card: forest `#2A4536`, radius 20 — "12 days exploring" / "Your longest streak yet" + 5 sunlight mini-bars (7px wide, pill, varying heights/opacity).
- Timeline grouped by day with italic serif labels ("Today — a good morning for finding things", "Yesterday").
- 2-col grid of discovery cards (`#FDFBF4`, radius 20): 110px photo, name 14/600, italic latin caption. Rare finds get a sunlight "✦ Rare" pill (24px, `rgba(232,176,75,.9)`, text `#4A3510`) top-right on photo.
- Bottom nav, 3 items only: Camera / My book / Explore. Icons as simple geometric glyphs, active = filled forest, labels 10.5px.

### 5. Living Map (`Map.tsx`, Leaflet + GBIF)
- Base `#E9E4D2` with soft green/blue radial terrain tints — use a muted warm Leaflet tile style (e.g. custom-styled tiles), never default OSM colors.
- Search pill 50px: "Who lives around here?" — glass over map (`rgba(253,251,244,.85)`, blur 12).
- Markers: solid color dots (terracotta/moss/sunlight) with 3px paper-white border + soft shadow + slow expanding pulse ring (2.4–3.2s, staggered). Clusters = bigger moss circle with white count.
- Bottom sheet (`#FDFBF4`, radius 28 top, drag handle): serif "Living near you" + "within 2 km", horizontal scroll of 150px cards (80px photo, name, friendly status: "Seen this week", "Blooming now").

### 6. Field Guide Chat (`Chat.tsx` / `Chatbot.tsx`)
- Header: 40px forest circle with sunlight leaf glyph, "Your field guide" + moss caption "Knows what you found today".
- Assistant bubbles: `#FDFBF4`, border, radius `20 20 20 6`. User: forest `#2A4536`, paper text, radius `20 20 6 20`. Max width ~80%.
- Context-aware species card renders inside an assistant bubble (thumb + name + italic "found 10 minutes ago").
- Typing indicator: 3 muted dots pulsing opacity (1.2s, 0.2s stagger) — no robotic spinner.
- Suggestion chips above input: pill, `#FDFBF4` + border, 12.5px.
- Input: 52px pill, placeholder "Ask about anything you've found…", mic ghost button + 38px forest round send.

## Interactions & Behavior
- Flow: open → camera → shutter → scanning state (1.5–3s) → result reveal → Save to my book (heart of the loop) → book/map/chat.
- All transitions spring-based (framer-motion, e.g. `stiffness 260 / damping 24`), 250–450ms. No linear easing on anything visible.
- Everything ambient "breathes" at 2.4–3.2s cycles; respect `prefers-reduced-motion`.
- Offline: scanning state falls back to "I'll finish identifying when you're back online" and queues the photo; journal and saved species fully readable offline.
- Save action: small burst of 3–4 sunlight particles from the button, card flies toward "My book" nav item.

## State Management
- Keep existing state: scan status FSM, `floraiq_history` localStorage (rename display to "My Nature Book"), Supabase chat sessions, GBIF fetches.
- New: `streakDays` (derived from history timestamps), `rareFind` flag from GBIF record counts (e.g. < 1,000 regional records ⇒ rare).

## Assets
- Fonts: Google Fonts — `Newsreader` (ital + opsz, weights 400–600) and `Instrument Sans` (400–700). Self-host for Capacitor/offline.
- Logo mark: forest rounded square + sunlight leaf (circle with one squared corner: `border-radius: 99px 99px 99px 2px`). Recreate as SVG.
- All striped areas in the HTML are placeholders for camera feed / user photos / species imagery.
- Remove emoji from nav (current `BottomNav.tsx` uses emoji) — replace with geometric glyph icons or lucide with 1.5px stroke.

## Files
- `FloraIQ Redesign.dc.html` — the design canvas. Open in a browser. Screens: `#2a` style guide, `#2b` camera home, `#2c` scanning, `#2d` species result, `#2e` nature book, `#2f` living map, `#2g` chat. `#t1` = deprecated dark direction.

## Suggested implementation order
1. `client/src/index.css` — swap `@theme` / `:root` tokens to the palette above, add fonts.
2. `BottomNav.tsx` → 3-item warm nav.
3. `Camera.tsx` + `ScanOverlay.tsx` → camera home + scanning state.
4. `PlantResult.tsx` → full-screen discovery card.
5. `History.tsx` → My Nature Book. Then Map, then Chat.
