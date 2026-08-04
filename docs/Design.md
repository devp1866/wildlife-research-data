# Design.md
## Wildlife Research Data Management Platform — Visual Design System

> **Purpose:** This is the design source of truth — color, type, layout, and voice. Any AI or developer building UI should derive choices from here rather than defaulting to generic dashboard styling (default blue-and-white SaaS look, generic cream/terracotta AI-template look, etc.). This is a **research tool**, not a marketing site — the design should feel like precise field equipment, not a startup landing page.

---

## 1. Design Direction

The subject is night-vision camera traps, topographic field maps, GPS coordinates, and researchers working with dense, precise data. **This direction now has two modes, deliberately different, per screen type:**

- **Data-dense screens** (Explorer, Review, tables, Documents tab): stay instrument-panel — precise, monospace data treatment, minimal decoration. This part of the earlier direction hasn't changed.
- **Landing page and Dashboard**: photography-forward. Real camera-trap imagery as hero content, richer use of the green palette, more visual warmth — this is where a researcher (or a professor watching a demo) forms a first impression, and a wall of text/data doesn't sell what this platform actually does. A wildlife platform that never shows wildlife in its own interface undersells itself.

Structural motif carried through both modes: **topographic contour lines**, now used more freely on the landing/dashboard (e.g. as a subtle background layer behind hero imagery) but still restrained on data screens.

**Revised avoid-list:** generic SaaS blue-and-white dashboards, the common "AI-generated" cream-background-plus-terracotta-accent look, and stock-photo tourism-brochure wildlife shots (posed, oversaturated, generic "safari" imagery). Real camera-trap-style photography — slightly grainy, naturalistic, sometimes night-vision-toned — is exactly right and should be embraced now, not avoided; that's the correction from the earlier version of this direction, which avoided photography entirely and was too conservative for a production-facing app.

---

## 2. Color Palette

| Token | Hex | Usage |
|---|---|---|
| `bg-base` | `#F7F8F4` | App background — warm off-white with a faint paper/field-notebook cast, not stark white |
| `bg-surface` | `#FFFFFF` | Cards, panels, sidebar |
| `bg-surface-sunken` | `#EEF0E9` | Table stripes, input backgrounds, inset areas |
| `border-subtle` | `#DCDFD4` | Dividers, card borders |
| `text-primary` | `#1B1F18` | Main text — near-black with a faint green undertone, not pure black |
| `text-secondary` | `#5C6255` | Secondary/muted text, labels |
| `accent-forest` | `#2F6B3C` | Primary interactive accent — deep forest green. Buttons, active states, links, confirmed data |
| `accent-amber` | `#B5720B` | Secondary accent — trail-marker amber, darkened for AA contrast on light backgrounds. Tags, "needs review" states, warnings |
| `accent-rust` | `#A6402F` | Error states, destructive actions |
| `accent-sky` | `#2A6F94` | Map/location-related UI only (GPS pins, map controls) — keeps map legible against the green system |
| `success` | `#2F6B3C` | Confirmed/verified states — same as `accent-forest` |
| `warning` | `#B5720B` | Same as `accent-amber`, used for status specifically |
| `error` | `#A6402F` | Same as `accent-rust`, used for status specifically |
| `canopy-deep` | `#173321` | Landing/dashboard hero panels only — a deep, rich green used behind or over photography (gradient overlays, hero section backgrounds). Not used on data-dense screens |
| `canopy-mid` | `#3E7A4E` | Secondary hero accent — gradient partner for `canopy-deep`, slightly brighter, for hero CTAs and photo overlay gradients |

**Light-first, by design.** This is a research/records tool reviewed in offices and field stations, often printed or screen-shared — a light background reads as more legible, more "official record," and matches how researchers actually work with this kind of data day-to-day. Every accent color above is deliberately darkened from a typical "vivid on dark" palette so it still passes WCAG AA against the light backgrounds — don't lighten them back up for a dark theme without re-checking contrast.

**Rule:** `accent-forest` is the one color reserved for primary actions and confirmed-data states — don't let amber, rust, and forest-green compete at equal visual weight on the same screen. Camera-trap image thumbnails (often dark/night shots) sit inside white-bordered cards so the images themselves stay the visual focal point, not the UI chrome around them.

**Dark mode:** not required for MVP. If added later as a stretch feature, invert using the same hue relationships (forest green, amber, rust stay the accent family) rather than introducing a different palette — but light is the default and the one to build against first.

---

## 3. Typography

| Role | Typeface | Usage |
|---|---|---|
| Display / Headings | **Space Grotesk** | Page titles, section headers — geometric, slightly technical character |
| Body / UI | **Inter** | Body text, buttons, form labels, nav |
| Data / Monospace | **JetBrains Mono** | GPS coordinates, timestamps, confidence scores, species scientific names, camera IDs — anything that is *data*, not prose |

**Why the monospace role matters here specifically:** this app displays a lot of precise values (`23.4587° N`, `0.94 confidence`, `2026-07-13T14:22:00Z`). Setting those in monospace instead of the body font makes the interface read as instrumentation and makes scanning tabular data genuinely easier — it's functional, not just stylistic.

**Type scale (base 16px):**
- Display: 32px / 40px line-height, Space Grotesk Medium
- H1: 24px / 32px, Space Grotesk Medium
- H2: 20px / 28px, Space Grotesk Medium
- Body: 15px / 22px, Inter Regular
- Small/Caption: 13px / 18px, Inter Regular, `text-secondary`
- Data/Mono: 14px / 20px, JetBrains Mono Regular

---

## 4. Layout & Signature Element

- **Base spacing unit:** 4px, scale in multiples of 4 (8/12/16/24/32/48)
- **Border radius:** small and consistent — 6px for cards/inputs, 4px for chips/tags. Avoid overly rounded ShadCN defaults; keep it closer to instrument-panel than consumer-app
- **Signature element:** a **thin topographic contour-line pattern** (subtle, low-opacity, single-color using `border-subtle`) used as a background texture *only* in two places: the login/auth screen and empty-state illustrations. Never used as decoration on data-dense screens — it would compete with real content there.
- **Explorer view (folder + tag system):** left rail = folder tree (indented, recursive), top bar = active tag filter chips (removable), main area = grid or list toggle of sightings. This mirrors familiar file-manager mental models (Google Drive / Finder) deliberately — researchers shouldn't have to learn a new interaction pattern for something this fundamental.
- **Camera trap image review screens:** treat the image as the hero — large preview, metadata (species guess, confidence, coordinates, timestamp) in a fixed side panel set in monospace, confirm/correct actions always visible without scrolling.

---

## 5. Component Notes (ShadCN customization)

- Buttons: primary = `accent-forest` background with `bg-base` (near-white) text; secondary = outline style using `border-subtle` on `bg-surface`
- Status badges (sighting status): color-coded using the palette above — `needs_review` = amber, `verified` = forest/success, `ml_failed` = rust, `unprocessed` = `text-secondary` neutral, `empty` = a muted neutral badge (not hidden — empty frames are kept data, they should read as "checked, nothing there," not as an error or absence)
- Tags (from the tag system): rendered as small pill chips, user-assignable colors allowed but default to `accent-amber` family so they stay visually distinct from status badges
- Charts (Recharts): use the palette's accent colors for series, `border-subtle` for gridlines, never default Recharts blue/orange

---

## 6. Writing & UI Copy Voice

- **Active voice, plain verbs.** "Confirm species," not "Submit classification." A button labeled "Upload" should never produce a toast that says "Ingestion complete" — keep the same word through the whole flow.
- **Name things by what the researcher controls**, not backend terms. Say "review queue," not "unverified_status records."
- **Empty states are an invitation, not an apology.** E.g., an empty folder: "No sightings here yet. Upload images or drag them into this folder." Not "No data found."
- **Errors state what happened and what to do**, without apologizing or being vague. E.g., "Upload failed — file exceeds 50MB. Try a smaller file or compress the video." Not "Something went wrong."
- **Data labels stay literal.** Confidence scores, coordinates, and timestamps are shown as-is (in monospace), not softened into vague language like "pretty confident."

---

## 7. Accessibility Baseline (non-negotiable, not a stretch goal)

- All interactive elements have visible keyboard focus states (use `accent-forest` outline, thick enough to read on white)
- Color is never the only signal for status — status badges carry text/icon, not just color
- Minimum contrast: body text on `bg-base`/`bg-surface` must meet WCAG AA (all accent hex values above were chosen/darkened specifically to clear this on light backgrounds)
- Respect `prefers-reduced-motion` for any transitions/animations

---

## 8. Sidebar Navigation (redesign target, Phase 4.9)

**Structure:** group by what the researcher is actually doing, not by data type alone. Suggested grouping, top to bottom:
- Dashboard (single entry, always first)
- Explorer (sightings/images)
- Documents (separate entry — per the Phase 4.9 decision to keep files and images from cluttering the same list)
- Analytics
- Map *(add when Phase 5 ships — don't build a placeholder link before then, per the Phase 4.95 rule against dead links during a demo)*
- Projects (or a project switcher, if the app is scoped to one active project at a time — pick one pattern and be consistent)
- Divider
- Settings, Support, About (lower-weight, smaller text, bottom-anchored — these are not primary navigation and shouldn't compete visually with the items above)

**Behavior:** collapsible to icon-only rail (common pattern, saves horizontal space on Explorer/Documents where content wants room) — persist the collapsed/expanded state per user, don't reset it every session. Active route gets a clear but restrained indicator (left border or filled icon background in `accent-forest`, not a loud full-row highlight).

**Style:** `bg-surface` background, `border-subtle` divider from main content, icons paired with labels (not icon-only by default — only in the collapsed state). Avoid the current flat/plain look by giving the active item real visual weight (background tint + icon color shift), and giving icon-to-label spacing enough room to not feel cramped — a common cause of sidebars reading as "too simple" is everything being the same visual weight with nothing to anchor the eye.

---

## 9. Landing Page & Dashboard — Photography-Forward Treatment

**Landing page (pre-login):**
- Hero section: full-width, real camera-trap-style photography (naturalistic, not stock-photo posed shots) with a `canopy-deep`-to-transparent gradient overlay for text legibility, headline in Space Grotesk, on top
- Below the hero: a 3-4 item feature showcase (upload → detect → organize → analyze, or similar), each paired with a supporting image or a simple icon-illustration in the green palette — not a wall of paragraph text
- Topographic contour line motif can appear here as a subtle full-width background layer, more freely than on data screens

**Dashboard (post-login, per Phase 4.9's "personal hub" rebuild):**
- A photography-backed header/banner area is appropriate here too (smaller than the landing hero — a strip, not a full section) — could rotate through recent/notable sightings' thumbnails rather than static stock imagery, which doubles as a way to surface real data
- Stat cards (total sightings, needs-review count, etc.) sit below the banner in a clean grid — these stay closer to the instrument-panel treatment (data-dense mode), since a dashboard needs to be scannable, not just pretty
- Upload and Analytics cards (from the earlier dashboard rebuild) should be visually distinct as actionable cards — real elevation/shadow and a hover state — versus the passive stat cards next to them, so it's visually obvious which cards you click versus which you just read