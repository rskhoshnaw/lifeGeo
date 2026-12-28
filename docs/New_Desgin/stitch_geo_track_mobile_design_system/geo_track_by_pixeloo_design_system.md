---
name: "Geo-Track by Pixeloo"
description: "Foundational design system for Geo-Track, a bilingual LTR/RTL mobile ERP for pharma field visits, orders, collections, and live team tracking."
---

## Overview

Geo-Track by Pixeloo is a field-ready mobile ERP designed for pharmaceutical distribution teams, medical representatives, and supervisors operating across English (LTR) and Kurdish Sorani / Arabic / Persian (RTL) locales. The visual language is **Corporate / Modern**: crisp, high-legibility, and calm under bright outdoor sunlight, pairing deep corporate trust with unmistakable semantic status color-coding.

All layouts are built for a `390x844` mobile viewport with automatic logical mirroring (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `rtl:rotate-180`) for RTL languages while keeping map zoom/compass controls in fixed physical positions.

---

## Colors

The palette preserves Pixeloo's exact brand and semantic hexes, paired with tonal container and text steps derived for WCAG AA contrast on light slate and white card surfaces.

- **Primary Corporate Blue (`primary` `#0F3D91`):** Top app bars, active bottom navigation pill, primary CTAs, and the Shift Hero Card gradient anchor (`primary` to `primary-deep` `#002B73`).
- **Accent / Success Green (`success` `#10B981`):** Active shift, visited status, positive balance, sell/order actions, and customer ID badges.
- **Warning Amber (`warning` `#F59E0B`):** Pending visits, no-order status, stationary with ignition, and the slim Offline Sync Banner.
- **Error Red (`error` `#EF4444`):** Overdue debt, alerts, no-sale, and speeding warnings.
- **Visit Purple (`visit` `#6366F1`):** Field visit check-in actions and badges.
- **Collect Teal (`collect` `#059669`):** Cash/invoice collections and payment actions.
- **Surfaces & Text:** `#F8FAFC` (`surface`) app canvas, `#FFFFFF` (`surface-card`) elevated cards, `#0F172A` (`on-surface`) primary text, `#64748B` (`on-surface-variant`) secondary metadata.

```yaml
colors:
  primary: "#0F3D91"
  on-primary: "#FFFFFF"
  primary-deep: "#002B73"
  primary-container: "#EEF0FF"
  on-primary-container: "#001848"
  success: "#10B981"
  on-success: "#002113"
  success-container: "#BEFFDC"
  on-success-container: "#003824"
  success-text: "#006C49"
  warning: "#F59E0B"
  on-warning: "#2A1700"
  warning-container: "#FFEEDE"
  on-warning-container: "#472A00"
  warning-text: "#855300"
  error: "#EF4444"
  on-error: "#410004"
  error-container: "#FFEDEB"
  on-error-container: "#68000A"
  error-text: "#B91A24"
  visit: "#6366F1"
  on-visit: "#070707"
  visit-container: "#F2EFFF"
  on-visit-container: "#1000A9"
  collect: "#059669"
  on-collect: "#1C1C1C"
  collect-container: "#BEFFDC"
  on-collect-container: "#002114"
  surface: "#F8FAFC"
  on-surface: "#0F172A"
  surface-card: "#FFFFFF"
  on-surface-card: "#0F172A"
  surface-container-low: "#F1F5F9"
  surface-container: "#E2E8F0"
  on-surface-variant: "#64748B"
  outline: "#CBD5E1"
  outline-variant: "#E2E8F0"
```

---

## Typography

Geo-Track uses **Inter** for LTR (English) and **Vazirmatn** (with **Noto Sans Arabic** fallback) for RTL (Kurdish Sorani, Arabic, Persian), ensuring full glyph coverage for Kurdish characters (`ڕ ێ ۆ چ گ ڤ پ`).

- **Hierarchy:** Screen Title `20px Bold`, Card Title `16px SemiBold`, Body `14px`, Caption `12px`.
- **Tabular Numbers:** All timers, GPS coordinates, invoice amounts, debt balances, and customer IDs use `tabular-nums` (`fontFeature: "tnum"`) to prevent horizontal jitter during live updates.
- **RTL Line Height:** RTL text levels (`rtl-*`) use slightly taller line heights (`22px`–`30px`) to accommodate Arabic/Kurdish diacritics and descenders cleanly.

```yaml
typography:
  metric-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.5px
    fontFeature: "tnum"
  screen-title:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.2px
  card-title:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  body:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-medium:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  caption:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  caption-bold:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.2px
  rtl-title:
    fontFamily: "Vazirmatn"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: 0px
  rtl-card-title:
    fontFamily: "Vazirmatn"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  rtl-body:
    fontFamily: "Vazirmatn"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  rtl-caption:
    fontFamily: "Vazirmatn"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

---

## Layout & Spacing

Designed for a `390x844` mobile viewport on a strict `4px` / `8px` grid.

- **Page Margins:** `16px` horizontal padding (`px-4`) on main content scroll areas.
- **Card Padding:** `16px` internal padding (`p-4`) on standard customer and summary cards; `20px` (`p-5`) on the Shift Hero Card.
- **Section & Card Gaps:** `12px` (`gap-3`) between stacked list cards; `16px` (`gap-4`) between major sections.
- **Navigation Clearance:** Main screens reserve `88px` bottom padding (`pb-24`) so content never hides behind the persistent 5-tab Bottom Navigation Bar or the floating action button (FAB).
- **RTL Mirroring:** Use CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`) across all shells, cards, and chips. Keep map zoom, compass, and GPS re-center controls anchored to physical `bottom-right` (`right-4`) regardless of `dir="rtl"`.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  nav-clearance: 88px
```

---

## Elevation & Depth

Geo-Track relies on **clean surface separation and soft ambient elevation** rather than heavy borders or dark-mode glows:

- **App Canvas (`#F8FAFC`):** Light slate base layer that frames crisp white cards without harsh contrast.
- **Standard Cards (`#FFFFFF`):** Soft ambient elevation (`0 2px 10px -2px rgba(15, 23, 42, 0.06), 0 1px 3px 0 rgba(15, 23, 42, 0.04)`) paired with a subtle `1px solid #E2E8F0` (`outline-variant`) hairline for outdoor glare legibility.
- **Shift Hero Card:** Deep corporate blue gradient (`#0F3D91` to `#002B73`) with elevated shadow (`0 10px 24px -6px rgba(15, 61, 145, 0.35)`).
- **Bottom Navigation Bar & FAB:** Top hairline border (`#E2E8F0`) on the bottom bar (`z-30`) and crisp shadow (`0 6px 16px -2px rgba(15, 61, 145, 0.35)`) on the circular FAB (`z-40`).

---

## Shapes

Friendly, modern enterprise geometry built around `16px` cards and pill-shaped interactive controls:

- **Cards & Hero Containers:** `16px` (`rounded-lg`)
- **Nested Elements & Icon Tiles:** `12px` (`rounded-md`)
- **Customer ID Badges & Mini Tags:** `8px` (`rounded`)
- **Pills, Status Chips, Buttons, Active Nav Indicator, & FAB:** `9999px` (`rounded-full`)

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

---

## Motion & Micro-interaction

Feedback is crisp and immediate for field reps working on the move.

- **Taps & State Changes:** `120ms` ease-out on buttons, chips, and bottom tab pills.
- **Swipeable Customer Card:** Smooth horizontal translate (`200ms` cubic-bezier) revealing quick Visit (Purple) and Collect (Teal) / Call actions.
- **GPS Live Pulse:** Subtle opacity/scale ring on the active shift GPS indicator dot only when a shift is active; never decorative.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

---

## Voice & Content Strategy

- **Tone:** Direct, operational, and unambiguous. Field reps glance at screens between pharmacy visits.
- **Capitalisation:** Title Case for screen titles and primary buttons (`Start Shift`, `Check In`); Sentence case for banners and helper copy (`Offline Mode – Data saved locally, will sync when online`).
- **Numbers & Currency:** Always use `tabular-nums` for shift timers (`04:28:15`), customer IDs (`2735`), and balances (`+$1,420.00`, `-$380.00 Overdue`).
- **Bilingual Readiness:** Keep button and tab labels concise (1–2 words) so English, Kurdish Sorani (`سەرەتا`, `کڕیاران`, `سەردان`, `داواکاری`, `نەخشە`), Arabic, and Persian fit without wrapping or truncation.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Banner** → `@components/banner.html` — `banner-info`, `banner-with-action`, `banner-dismissible`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
