---
name: "LifeDrop — Multi-Theme ERP Design System"
description: "Production-ready, dual-theme (Light/Dark + Emerald Green / Ruby & Tangerine) design system and top-nav application shell for LifeDrop, a modern web-based ERP for distribution, sales, inventory, logistics, and accounting."
---

## Overview

LifeDrop is a modern, high-clarity web-based ERP built for distribution, sales, inventory, logistics, and accounting teams operating across desktop and mobile in both LTR (English) and RTL (Kurdish/Arabic/Persian) locales. Its visual language blends **Corporate / Modern** precision with **Minimalist** spatial discipline: crisp 1px borders, generous 8px-grid breathing room, sharp typographic hierarchy, and zero-clutter top-bar navigation.

### Critical Layout & Architecture Rules

- **No Sidebars Anywhere:** Never render a left or right sidebar on any viewport. Use ONLY a responsive Top Navigation Bar (`<header>`) paired with a full-width `<main>` content area.
- **Mobile Navigation:** On mobile (`< 1024px`), keep the LifeDrop logo, Global Search icon, Quick Create (`+`), Notifications bell, and Menu button visible in the top bar. Module links open in a full-width slide-down sheet/drawer directly below the header—never a side drawer.
- **Multi-Theme CSS Variables:** All surfaces, text, borders, and brand accents are driven by semantic CSS variables (`--bg-app`, `--bg-card`, `--bg-elevated`, `--border-subtle`, `--text-main`, `--text-muted`, `--accent-primary`, `--accent-primary-hover`, `--accent-secondary`, `--accent-secondary-hover`, `--accent-soft`, `--accent-gradient`) switched via `[data-mode="light"|"dark"]` and `[data-palette="emerald"|"ruby"]`.
- **Error vs. Brand Distinction:** Because the "Ruby & Tangerine" palette uses `#E11D48` and `#F97316`, all Danger/Error states (`#DC2626`) MUST pair with explicit error iconography (`error` / `report` / `cancel`) and clear status text so they are never confused with brand CTAs or highlights.
- **RTL & LTR Parity:** Support `dir="rtl"` seamlessly using logical spacing (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`) and `Vazirmatn` + `Inter` for crisp bilingual numerals and tables.

## Colors

LifeDrop supports two independent theme axes—**Mode** (`Light` / `Dark` / `System`) and **Accent Palette** (`Emerald Green` / `Ruby & Tangerine`)—yielding four distinct combinations over a shared semantic status layer.

- **Light Surfaces:** Cool slate-tinted canvas (`#F8FAFC`) with pure white cards (`#FFFFFF`), elevated slate wells (`#F1F5F9`), crisp `#E2E8F0` borders, and deep slate ink (`#0F172A` / `#64748B`).
- **Dark Surfaces:** Deep midnight navy (`#0B1120`) with elevated slate cards (`#151E2E`), interactive wells (`#1E293B`), `#2B3A52` borders, and crisp `#F8FAFC` / `#94A3B8` text.
- **Accent Palette A — Emerald Green:** `#10B981` primary (`#059669` hover), `#14B8A6` teal secondary, `rgba(16, 185, 129, 0.14)` soft tint, and `linear-gradient(135deg, #10B981, #14B8A6)`.
- **Accent Palette B — Ruby & Tangerine:** `#F97316` bold tangerine primary CTA (`#EA580C` hover), `#E11D48` deep ruby secondary (`#BE123C` hover), `rgba(249, 115, 22, 0.14)` soft tint, and `linear-gradient(135deg, #E11D48, #F97316)`.
- **Semantic Status:** Shared high-contrast status hues—Success `#10B981`, Warning `#F59E0B`, Danger/Error `#DC2626`, Info `#3B82F6`.

```yaml
colors:
  emerald-primary: "#10B981"
  emerald-hover: "#059669"
  emerald-secondary: "#14B8A6"
  ruby-primary: "#F97316"
  ruby-hover: "#EA580C"
  ruby-secondary: "#E11D48"
  ruby-secondary-hover: "#BE123C"
  success: "#10B981"
  warning: "#F59E0B"
  danger: "#DC2626"
  info: "#3B82F6"
  light:
    bg-app: "#F8FAFC"
    bg-card: "#FFFFFF"
    bg-elevated: "#F1F5F9"
    border-subtle: "#E2E8F0"
    text-main: "#0F172A"
    text-muted: "#64748B"
    primary: "#047857"
    on-primary: "#FFFFFF"
    surface: "#FFFFFF"
    on-surface: "#0F172A"
  dark:
    bg-app: "#0B1120"
    bg-card: "#151E2E"
    bg-elevated: "#1E293B"
    border-subtle: "#2B3A52"
    text-main: "#F8FAFC"
    text-muted: "#94A3B8"
    primary: "#10B981"
    on-primary: "#0B1120"
    surface: "#151E2E"
    on-surface: "#F8FAFC"
```

## Typography

LifeDrop pairs **Outfit** for geometric, authoritative display and section headings with **Inter** and **Vazirmatn** for ultra-legible UI controls, dense data tables, and bilingual LTR/RTL numerals (`tabular-nums`).

```yaml
typography:
  display-lg:
    fontFamily: "Outfit"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Outfit"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Outfit"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Outfit"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-sm:
    fontFamily: "Outfit"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-rtl:
    fontFamily: "Vazirmatn"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.4px
```

## Layout & Spacing

A strict **8px spacing system** (with a `4px` micro-step for tight icon-to-label gaps) governs all padding, gutters, and vertical rhythm. Desktop layouts use a full-width top header (`max-w-[1440px]` inner container) and breathable `24px`–`32px` outer page margins, collapsing smoothly to `16px` margins on mobile.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface stepping** (`--bg-app` -> `--bg-card` -> `--bg-elevated`) and crisp `1px` `--border-subtle` hairlines, augmented by soft layered ambient shadows on cards and floating popovers (`0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -4px rgba(15,23,42,0.06)` in Light mode; deeper `rgba(2,6,23,0.45)` shadows in Dark mode). Cards elevate subtly on hover without layout shift.

## Shapes

Cards and major dashboard containers use generous `rounded-2xl` (`20px`) corners; inputs, dropdown items, and compact buttons use `rounded-xl` (`12px`); status badges and switcher pills use `rounded-full` (`9999px`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are crisp and immediate. Button hovers, theme transitions, and focus rings resolve in `150ms`; dropdown mega-menus and mobile slide-down sheets decelerate smoothly over `220ms`. Honour `prefers-reduced-motion` and animate only `transform`, `opacity`, `background-color`, and `border-color`.

```yaml
motion:
  state-change:
    duration: 150ms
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

## Voice & Content Strategy

- **Tone:** Clear, operational, and calm—built for warehouse managers, dispatchers, sales reps, and accountants who scan numbers fast.
- **Capitalisation:** Title Case for top-level navigation modules and card headers; Sentence case for form labels, helper text, and table descriptions.
- **Button Labels:** Action-oriented verb phrases (`Create Order`, `Export Ledger`, `Sync Inventory`), never vague labels like `Submit` or `OK`.
- **Numbers & Dates:** Always apply `tabular-nums` to KPI values, prices, SKUs, invoice totals, and timestamps.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
