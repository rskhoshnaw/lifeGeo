# LIFEDROP_ERP_IMPLEMENTATION_GUIDE.md

> ## به‌روزرسانی ۲۰۲۶-۱۲-۲۸: این بخش بر متن پایین مقدم است
>
> متن راهنما (بخش‌های ۱ تا ۱۶) بدون تغییر نگه داشته شده است. هر جا با جدول زیر یا با تصمیم مالک فرق دارد، جدول درست است.
> وضعیت ساخت هر جزء: `docs/DESIGN-COVERAGE.md`. صفحه‌های بدون backend: `docs/PLANNED-FEATURES.md`. قالب تصویری صفحه‌ها فقط در شاخهٔ `claude/stitch-design-inputs` است.
>
> | بخش راهنما | آنچه حالا درست است |
> |---|---|
> | ۱.۲ نقش‌ها | نقش‌های واقعی: CompanyManager، SalesManager، Supervisor، FinanceManager، SalesRep، ScientificRep، WarehouseManager، CentralWarehouse، Driver، WholesalerOfficer، TvDisplay (`docs/ROLES-MATRIX.md`). نام افراد در راهنما ساختگی است. |
> | ۱.۴ و ۷ گردش کار | سقف‌ها (تخفیف ۵٪، خرید ۱۰٬۰۰۰ دلار) نمونه‌اند، نه تصمیم مالک. فاکتور قبل از تحویل تثبیت می‌شود و همان لحظه در `customer_ledger` می‌نشیند، نه بعد از امضای راننده. |
> | ۲.۲ و ۲.۴ منو و آدرس | ۹ گروه منو به‌جای ۱۲ لینک؛ آدرس صفحه به شکل `#/orders`. بدون سایدبار (مثل راهنما). |
> | ۳.۱ رنگ | چهار تم: سبز کاجی و رنگ‌های فعلی، هر کدام روشن و تاریک؛ گزینهٔ «سیستم». تم Ruby ساخته نمی‌شود. |
> | ۴ صفحه‌ها | ظاهر همهٔ صفحه‌های پنل وب ساخته شده است (PR 317 تا 325). ۱۰ صفحه هنوز «در حال ساخت» است. |
> | ۴.۵ و ۸ وضعیت سفارش | وضعیت‌های واقعی: placed، preparing، ready، handed_over، picked_up، on_the_way، delivered، delivery_failed، cancelled. |
> | ۴.۲۶ شماره‌گذاری | فاکتور فروش: برای هر انبار و هر سال، از ۱۰۰۰۰ (تصمیم مالک). شمارهٔ سندهای تازه (خرید، GRN، سند حسابداری) هنوز تصمیم نشده است. |
> | ۴.۲۸ پرداخت | روش‌های موجود: نقد، FastPay، FIB، سایر. ZainCash، QiCard و اتصال بانک وجود ندارد. |
> | ۸ مدل داده | فیلدهای `...Usd` درست نیستند: هر سند یک ارز دارد (IQD یا USD) و فعلاً تبدیلی انجام نمی‌شود. |
> | ۹ ارز و مالیات | نرخ ۱۳۱۰، سال مالی، مالیات ۰٪ و شمارهٔ مالیاتی نمونه‌اند. تصمیم‌ها در پرامپت ۳ `docs/NEXT-CHAT-PROMPTS.md` پرسیده می‌شود. ساعت‌ها در پنل به وقت عراق است، نه UTC. |
> | ۱۲ و ۱۳ فناوری و پوشه‌ها | پشتهٔ موجود می‌ماند: React 19، Vite، Tailwind 4، `api/client.ts`، `useLoad`، MapLibre. React Router، TanStack Query، Zustand، zod و Axios اضافه نمی‌شوند. |
> | ۱۴ نقشهٔ راه | ترتیب کار فقط در `docs/IMPLEMENTATION-PLAN.md` است: اول ERP (۵.۱۴۶)، بعد دیزاین اپلیکیشن موبایل. |

---

> **Primary UI/UX & Frontend Engineering Source of Truth**  
> **Project:** LifeDrop ERP (Distribution, Medical/Beverage Supply, Field Sales, Fleet Logistics, Warehouse & Accounting)  
> **Source Artifacts Analyzed:** `/workspace/DESIGN.md`, `/workspace/tailwind.config.js`, `/workspace/components/*` (5 component sticker sheets), and `/workspace/screens/*` (31 HTML screen prototypes across desktop and mobile).  
> **Rule of Fidelity:** Every value marked **Observed** is extracted directly from the Stitch HTML/CSS/YAML files. Any detail not present in the prototypes is explicitly marked **`NOT SPECIFIED`**.

---

## 1. Project Overview

### 1.1 ERP Purpose & Business Scope
LifeDrop ERP is a bilingual (LTR English + RTL Kurdish/Arabic/Persian), multi-currency (**USD** and **IQD**) enterprise resource planning web application designed for regional distribution, medical/sterile fluids, supplements, and beverage wholesale operations (modeled around Erbil, Ankawa, Sulaymaniyah, Duhok, Kirkuk, and Baghdad zones).

It unifies:
- **Executive Command & BI:** Real-time KPIs, period-over-period comparisons, and custom report building.
- **Sales & Order Fulfillment:** Multi-channel order lifecycle (Pending → Approved → Loading → Out for Delivery → Delivered / Returned / Cancelled), credit-limit enforcement, and RMA/credit notes.
- **Field Sales & Fleet Logistics:** Live GPS fleet map, 30-day historical route playback, 4-level geographic hierarchy (City → Area → Street → Alley), and rep performance leaderboards.
- **Procurement & Warehouse:** Multi-warehouse stock ledger, batch/expiry FEFO tracking, stock transfers, stock counts, suppliers, Purchase Orders (PO), and Goods Receipt Notes (GRN).
- **Accounting & Financial Reporting:** General Ledger, AR/AP, Cash & Bank, Checks, Journal Vouchers, Financial Statements (P&L, Balance Sheet, Cash Flow, Trial Balance), and PDF-ready printable documents.
- **Governance & Operations:** Multi-level L1/L2 approval queues, immutable audit trail, RBAC user/role matrix, global `⌘K` command palette, notification center, and external integrations (WhatsApp/SMS, GPS, ZainCash/FastPay/Bank feeds, Excel/CSV, REST API).

### 1.2 Target Users & User Roles
Observed across `UsersRoles.html`, `ApprovalsAudit.html`, and `MobileFieldApp.html`:

| Role | Primary Workspace | Core Responsibilities & Observed Permissions |
| :--- | :--- | :--- |
| **Admin / Super Admin** (`Sara Nouri`) | Desktop Web | Full CRUD + Approve across all modules, RBAC matrix management, system settings, API keys. |
| **Finance Director (L2)** (`Azad Kareem`, avatar `AK`) | Desktop Web | L2 final approval for POs > $10,000, supplier wire payments, stock write-offs, balanced JVs, financial statements. |
| **Branch / Operations Manager (L1)** (`Dara Mahmood`) | Desktop + Mobile Manager Tab | L1 approvals (e.g., discount overrides), sales team oversight, fleet monitoring, order dispatch. |
| **Field Sales Rep / Visitor** (`Zana Kareem`, `Karwan Mohammed`, `Sara Ali`) | Mobile Field App (`390px`) + Desktop | Route check-ins, creating customer orders, collecting payments, viewing assigned customers/zones. Read-only on Financial Statements (`403` guard). |
| **Delivery Driver** (`Karwan Hassan` — Van #4, `Zana Rashid`) | Mobile Driver Tab | Delivery queue, turn-by-turn navigation, Proof of Delivery (POD) signature capture. |
| **Warehouse Staff** | Mobile Warehouse Tab + Desktop Warehouse | Barcode scanning, picking queue verification, GRN receiving, stock counts, batch/expiry checks. |

### 1.3 Complete Module Inventory (31 Screens + 5 Component Sheets)

| # | Screen File | Node ID | Viewport | Primary Nav Active |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `screens/dashboard/Dashboard.html` | `node_16563781330955619009` | Desktop (1280px) | `Dashboard` |
| 2 | `screens/app-shell-desktop/AppShellDesktop.html` | `node_3070165186759126095` | Desktop (1280px) | None (Shell) |
| 3 | `screens/app-shell-mobile/AppShellMobile.html` | `node_16331285306163471386` | Mobile (390px) | None (Mobile Drawer) |
| 4 | `screens/theme-component-showcase/ThemeComponentShowcase.html` | `node_9027674440015751396` | Desktop (1280px) | None (4-Theme Matrix) |
| 5 | `screens/products/Products.html` | `node_14462961546240566107` | Desktop (1280px) | `Products` |
| 6 | `screens/orders/Orders.html` | `node_8442244983595055427` | Desktop (1280px) | `Orders` |
| 7 | `screens/customers/Customers.html` | `node_9064304056365528925` | Desktop (1280px) | `Customers` |
| 8 | `screens/sales-reps-performance/SalesRepsPerformance.html` | `node_17743062280953605442` | Desktop (1280px) | `Sales & Reps` |
| 9 | `screens/live-map/LiveMap.html` | `node_12041800652278336941` | Desktop (1280px) | `Live Map` |
| 10 | `screens/route-history/RouteHistory.html` | `node_11238376220777870925` | Desktop (1280px) | `Route History` |
| 11 | `screens/locations/Locations.html` | `node_12433704238478818484` | Desktop (1280px) | `Locations` |
| 12 | `screens/warehouse/Warehouse.html` | `node_14590061622782248026` | Desktop (1280px) | `Warehouse` |
| 13 | `screens/suppliers/Suppliers.html` | `node_2022896859235541827` | Desktop (1280px) | `Warehouse` |
| 14 | `screens/accounting-overview/AccountingOverview.html` | `node_15024385631211720126` | Desktop (1280px) | `Accounting` |
| 15 | `screens/financial-statements/FinancialStatements.html` | `node_1085380991191247223` | Desktop (1280px) | `Accounting` |
| 16 | `screens/sales-reports/SalesReports.html` | `node_5460394036052790276` | Desktop (1280px) | `Reports` |
| 17 | `screens/users-roles/UsersRoles.html` | `node_6195383466580783621` | Desktop (1280px) | `Users` |
| 18 | `screens/settings/Settings.html` | `node_1778952460997743303` | Desktop (1280px) | `Users` |
| 19 | `screens/returns-credits/ReturnsCredits.html` | `node_4007206236415960177` | Desktop (1280px) | `Orders` |
| 20 | `screens/command-palette/CommandPalette.html` | `node_16246360288923017937` | Desktop (1280px) | `Dashboard` |
| 21 | `screens/notification-center/NotificationCenter.html` | `node_4147828974516846971` | Desktop (1280px) | `Dashboard` |
| 22 | `screens/create-edit-forms/CreateEditForms.html` | `node_16064114950214612411` | Desktop (1280px) | `Orders` |
| 23 | `screens/record-detail/RecordDetail.html` | `node_229718845190532109` | Desktop (1280px) | `Orders` |
| 24 | `screens/approvals-audit/ApprovalsAudit.html` | `node_821757889630694131` | Desktop (1280px) | `Accounting` |
| 25 | `screens/states-validation/StatesValidation.html` | `node_1216506811191747741` | Desktop (1280px) | `Users` |
| 26 | `screens/mobile-field-app/MobileFieldApp.html` | `node_17769501095430203941` | Mobile (390px) | Mobile Role Tabs |
| 27 | `screens/document-templates/DocumentTemplates.html` | `node_15940298890153562151` | Desktop (1280px) | `Accounting` |
| 28 | `screens/advanced-reports/AdvancedReports.html` | `node_16685680403967286039` | Desktop (1280px) | `Reports` |
| 29 | `screens/integrations/Integrations.html` | `node_12171053167255275472` | Desktop (1280px) | `Users` |
| 30 | `screens/business-intelligence/BusinessIntelligence.html` | `node_2962807538839204181` | Desktop (1280px) | `Reports` |
| 31 | `screens/system-audit/SystemAudit.html` | `node_6397338465084104139` | Desktop (1280px) | `Users` |

### 1.4 Main Business Workflows
1. **Order-to-Cash (O2C):** Customer Check-in / Order Creation → Credit Limit Check → L1/L2 Approval (if discount > 5% or over limit) → Warehouse Pick & Dispatch → Driver POD Signature → Tax Invoice + QR Generation → Payment Collection (Cash/ZainCash/Bank) → GL Posting.
2. **Procure-to-Pay (P2P):** Low-Stock Alert → Purchase Order Creation → L1/L2 Approval (if > $10,000) → Goods Receipt Note (GRN) + Batch/Expiry Entry → 3-Way Match (PO + GRN + Supplier Bill) → Payment Voucher Release.
3. **Returns & Credit Notes:** Customer RMA / Supplier Return → QA Disposition (Restock vs Damaged Quarantine) → Credit/Debit Note Issuance → GL & Inventory Adjustment.

---

## 2. Complete Application Architecture

### 2.1 Application Shell & Layout Structure
**CRITICAL RULE (`DESIGN.md`):**
- **NO SIDEBARS ANYWHERE.** Neither left nor right persistent sidebars are permitted on any viewport.
- The shell consists solely of a sticky **Top Navigation Bar** (`<header class="sticky top-0 z-30 border-b themed-border">`) and a centered full-width `<main class="flex-1 max-w-[1440px] w-full mx-auto px-gutter-lg py-gutter-lg">` container.

```mermaid
flowchart TB
    Header["Sticky Top Header (bg-card, border-b)"]
    Row1["Row 1 (h-16): Brand Logo + Global Search (⌘K) | Quick Create + Synced Pill + Bell (4) + Theme Popover + RTL Toggle + User Avatar (AK)"]
    Row2["Row 2 (h-11, border-t): Centered 12-Module Horizontal Nav"]
    MobileHeader["Mobile Header (<1024px, h-14): Logo | Search + Quick Create (+) + Bell (4) + Menu Button"]
    MobileDrawer["Mobile Slide-Down Sheet (Full-Width below header): Synced + RTL + 2-Col Module Grid + Theme Controls"]
    Main["Main Content Area (max-w-[1440px], px-gutter-lg, py-gutter-lg)"]

    Header --> Row1 --> Row2 --> Main
    MobileHeader --> MobileDrawer --> Main
```

### 2.2 Top Navigation Bar (Desktop)
- **Row 1 (`h-16`, `max-w-[1440px] mx-auto px-gutter-lg flex items-center justify-between gap-gutter-md`):**
  - **Start:** LifeDrop `water_drop` 36×36px (`w-9 h-9 rounded-xl themed-cta`) + `LifeDrop` (`font-headline text-headline-md`) + Global Search input (`max-w-md`, `⌘K` badge at `end-2.5`).
  - **End:** `Quick Create` primary gradient CTA (`+`), `Synced` status pill (green dot + `Synced`), Notification Bell (`4` red numeric badge), `Theme` dropdown button (opens `#theme-popover` with Light/Dark/System + Emerald Green/Ruby & Tangerine), `EN / LTR` RTL toggle (`#rtl-toggle-btn`), and User Avatar (`AK` 28×28px circle).
- **Row 2 (`h-11 border-t themed-border`):**
  - Centered horizontal flex row (`justify-center gap-1`) with **12 primary module links**:
    1. `Dashboard` (`/dashboard`)
    2. `Products` (`/products`)
    3. `Orders` (`/orders`)
    4. `Customers` (`/customers`)
    5. `Sales & Reps` (`/sales-reps`)
    6. `Live Map` (`/live-map`)
    7. `Route History` (`/route-history`)
    8. `Locations` (`/locations`)
    9. `Warehouse` (`/warehouse`)
    10. `Accounting` (`/accounting`)
    11. `Reports` (`/reports`)
    12. `Users` (`/users`)
  - Active item uses `aria-current="page"` and `.themed-nav-active`.

### 2.3 Mobile Navigation (`< 1024px`)
- **Top Bar (`h-14 px-gutter-md`):** LifeDrop logo (`w-8 h-8`), icon-only Global Search (`w-9 h-9`), icon-only Quick Create (`w-9 h-9 themed-cta`), Notification Bell (`4` badge), and Menu toggle button (`aria-expanded`).
- **Slide-Down Sheet (`#mobile-slide-sheet`):** Full-width vertical panel directly below `<header>` (never a side drawer). Contains:
  - Status & RTL toggle row (`Online • Synced` + `EN / LTR`).
  - 12 Module links in a `grid-cols-2 gap-gutter-xs` grid with Material Symbols icons.
  - Inline Mode (`Light` / `Dark` / `System`) and Accent (`Emerald` / `Ruby`) switchers.

### 2.4 Page Hierarchy & Routing Structure

```mermaid
flowchart LR
    Root["/"] --> Dash["/dashboard (Executive Dashboard)"]
    Root --> Prod["/products (Products & SKU)"]
    Root --> Ord["/orders (Orders)"]
    Ord --> OrdNew["/orders/new (CreateEditForms)"]
    Ord --> OrdDet["/orders/:id (RecordDetail)"]
    Ord --> Ret["/returns (ReturnsCredits)"]
    Root --> Cust["/customers (Customers)"]
    Root --> Reps["/sales-reps (SalesRepsPerformance)"]
    Root --> Map["/live-map (LiveMap)"]
    Root --> Route["/route-history (RouteHistory)"]
    Root --> Loc["/locations (Locations)"]
    Root --> Wh["/warehouse (Warehouse)"]
    Wh --> Sup["/procurement (Suppliers & GRN)"]
    Root --> Acc["/accounting (AccountingOverview)"]
    Acc --> Fin["/accounting/statements (FinancialStatements)"]
    Acc --> App["/accounting/approvals (ApprovalsAudit)"]
    Acc --> Docs["/accounting/documents (DocumentTemplates)"]
    Root --> Rep["/reports (SalesReports)"]
    Rep --> AdvRep["/reports/advanced (AdvancedReports)"]
    Rep --> BI["/reports/bi (BusinessIntelligence)"]
    Root --> Usr["/users (UsersRoles)"]
    Usr --> Set["/settings (Settings)"]
    Usr --> Int["/integrations (Integrations)"]
    Usr --> Audit["/system-audit (SystemAudit)"]
    Usr --> States["/system-states (StatesValidation)"]
    Root --> Mobile["/mobile (MobileFieldApp)"]
```

---

## 3. Design System & Design Tokens

All values below are **Observed** from `/workspace/DESIGN.md`, `/workspace/tailwind.config.js`, and screen `<style>` blocks.

### 3.1 Color Palette (HEX / RGB)

#### Surface & Ink Tokens (Light vs Dark Mode)
| Token / CSS Variable | Light Mode (`[data-mode="light"]`) | Dark Mode (`[data-mode="dark"]`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-app` | `#F8FAFC` | `#0B1120` | Page canvas background |
| `--bg-card` | `#FFFFFF` | `#151E2E` | Cards, header, modals, pill containers |
| `--bg-elevated` | `#F1F5F9` | `#1E293B` | Input wells, table headers, subtle pills |
| `--border-subtle` | `#E2E8F0` | `#2B3A52` | 1px hairlines, dividers, card borders |
| `--text-main` | `#0F172A` | `#F8FAFC` | Primary headings, body text, table values |
| `--text-muted` | `#475569` (HTML) / `#64748B` (DESIGN.md) | `#94A3B8` | Secondary labels, placeholders, captions |
| `--card-shadow` | `0 1px 2px rgba(15,23,42,0.04), 0 8px 20px -4px rgba(15,23,42,0.06)` | `0 2px 6px rgba(2,6,23,0.45), 0 12px 24px -6px rgba(2,6,23,0.55)` | Elevated card ambient shadow |

#### Brand Accent Palettes
| Token / CSS Variable | Emerald Green (`[data-palette="emerald"]`) | Ruby & Tangerine (`[data-palette="ruby"]`) |
| :--- | :--- | :--- |
| `--accent-primary` | `#10B981` (Hover: `#059669`) | `#F97316` (Hover: `#EA580C`) |
| `--accent-secondary` | `#14B8A6` | `#E11D48` (Hover: `#BE123C`) |
| `--accent-soft` | `rgba(16, 185, 129, 0.14)` | `rgba(249, 115, 22, 0.14)` |
| `--accent-gradient` | `linear-gradient(135deg, #10B981, #14B8A6)` | `linear-gradient(135deg, #E11D48, #F97316)` |
| `--accent-on-cta` | `#06281E` | `#0B1120` (Desktop) / `#FFFFFF` (Mobile) |
| `--accent-text` (Light / Dark) | `#047857` / `#34D399` | `#C2410C` / `#FB923C` |

> **Contrast Rule (Observed):** Never place `.themed-nav-active` inside a `.themed-elevated` (`#F1F5F9`) container in Light Mode—the blended background drops contrast to `4.40:1`. Always use `.themed-card` (`#FFFFFF`) as the container behind `.themed-nav-active` pills.

#### Semantic Status Tokens
| Status | Light Text | Light Background | Dark Text | Dark Background | Base Tailwind Color |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Success** | `#047857` | `rgba(16, 185, 129, 0.12)` | `#6EE7B7` | `rgba(16, 185, 129, 0.16)` | `#10B981` |
| **Warning** | `#92400E` | `rgba(245, 158, 11, 0.14)` | `#FCD34D` | `rgba(245, 158, 11, 0.16)` | `#F59E0B` |
| **Danger / Error** | `#B91C1C` | `rgba(220, 38, 38, 0.10)` | `#FCA5A5` | `rgba(220, 38, 38, 0.18)` | `#DC2626` |
| **Info** | `#1D4ED8` | `rgba(59, 130, 246, 0.12)` | `#93C5FD` | `rgba(59, 130, 246, 0.18)` | `#3B82F6` |

### 3.2 Typography
- **Font Families:**
  - `display`, `headline`, `title`: `"Outfit", sans-serif` (weights `500`, `600`, `700`)
  - `body`, `label`: `"Inter", sans-serif` (weights `400`, `500`, `600`, `700`)
  - `body-rtl`: `"Vazirmatn", sans-serif` (weights `400`, `500`, `600`, `700`)
  - **Icons:** `Material Symbols Outlined` (`wght,FILL@100..700,0..1`, `display: inline-block; width: 1em; height: 1em; line-height: 1 !important; direction: ltr;`)
- **Type Scale (`tailwind.config.js`):**
  - `display-lg`: `36px` / `44px` / `-0.5px` / `700`
  - `display-lg-mobile`: `28px` / `34px` / `-0.25px` / `700`
  - `headline-lg`: `24px` / `32px` / `-0.25px` / `600`
  - `headline-md`: `18px` / `26px` / `0px` / `600`
  - `title-sm`: `15px` / `22px` / `0px` / `600`
  - `body-lg`: `16px` / `24px` / `0px` / `400`
  - `body-md`: `14px` / `20px` / `0px` / `400`
  - `body-rtl`: `14px` / `22px` / `0px` / `400`
  - `label-lg`: `14px` / `20px` / `0px` / `500`
  - `label-md`: `12px` / `16px` / `0.25px` / `500`
  - `label-sm`: `12px` / `14px` / `0.4px` / `600`
- **Numerals:** Always apply `tabular-nums` to KPIs, currency, dates, SKUs, phone numbers, and table numeric columns.

### 3.3 Spacing, Radius, Motion & States
- **8px Spacing Scale (`tailwind.config.js`):** `gutter-xs: 4px`, `gutter-sm: 8px`, `gutter-md: 16px`, `gutter-lg: 24px`, `gutter-xl: 32px`, `section: 48px`, `page-margin: 24px`.
- **Border Radius:** `sm: 6px`, `DEFAULT: 8px`, `md: 12px` (buttons/inputs), `lg: 16px`, `xl: 20px`, `2xl: 24px` (cards/drawers), `full: 9999px` (badges/avatars).
- **Motion:** `state-change: 150ms ease-out`, `surface-enter: 220ms cubic-bezier(0.2, 0, 0, 1)`, `surface-exit: 150ms cubic-bezier(0.3, 0, 1, 1)`.
- **Interactive States:**
  - **Hover:** Subtle surface tint (`hover:bg-light-bg-elevated`) or shadow elevation (`hover:shadow-md`).
  - **Focus:** `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-primary focus-visible:ring-offset-2`.
  - **Disabled:** `disabled:opacity-50 disabled:pointer-events-none` (`opacity: 0.45; cursor: not-allowed` in RBAC simulator).
  - **Selected / Active:** `.themed-nav-active` (`--accent-soft` background + `--accent-text` foreground).

---

## 4. Complete Screen-by-Screen Documentation

Every screen uses the standard sticky Top Navigation Bar (Section 2.2) unless noted otherwise.

### 4.1 Executive Dashboard (`Dashboard.html`)
- **Nav Active:** `Dashboard`
- **Header:** `Executive Command Center / داشبورد مدیریت`, Date Range selector (`Today (Dec 18)`, `Last 7 Days`, `This Month (Dec)`, `Q4 2026`), `+ New Order`, `+ Purchase Order`.
- **KPIs:** 4–6 executive KPI cards (Net Revenue, Orders Today, Collections, Pending Approvals, Low Stock Alerts, Active Fleet).
- **Content Sections:**
  - `Sales vs. Collections (Last 7 Days)` chart card.
  - `Pending Approvals` quick-action queue (`Approve` / `Review` buttons).
  - `Top Moving Products Today` list with product thumbnails.
  - `Active Field & Delivery Snapshot` live rep/driver status.
- **Relationships:** Links to Orders, Approvals, Products, Live Map, and Accounting.

### 4.2 Application Shell & Skeleton (`AppShellDesktop.html` & `AppShellMobile.html`)
- **Desktop (`AppShellDesktop.html`):** Reference shell showing `Operations Overview` with skeleton loading placeholders (`skeleton-bar`), Theme Popover (`Light`/`Dark`/`System` + `Emerald Green`/`Ruby & Tangerine`), and RTL toggle.
- **Mobile (`AppShellMobile.html`):** `390px` reference shell with `h-14` top bar and `#mobile-slide-sheet` 2-column module drawer + inline theme controls.

### 4.3 Theme & Component Showcase (`ThemeComponentShowcase.html`)
- **Layout:** 2×2 matrix displaying all 4 theme combinations (`1. Light + Emerald Green`, `2. Dark + Emerald Green`, `3. Light + Ruby & Tangerine`, `4. Dark + Ruby & Tangerine`), each containing `Quick SKU Lookup`, `Create Order`, `Export CSV`, status badges, and a mini `Order / Customer / Amount` table.

### 4.4 Products & SKU Management (`Products.html`)
- **Nav Active:** `Products`
- **Header & Buttons:** `Products / محصولات`, `+ Add New Product`, `Import Excel`, `Export`, `Print Barcode Labels`.
- **View Toggle:** `Grid` vs `Table` view.
- **Filters:** `Search Name or SKU`, `Category` (`IV & Sterile Fluids`, `Vitamins & Supplements`, `Syrups & Oral Liquids`, etc.), `Volume / Size` (`1L`, `500ml`, `250g`, `60 Caps`), `Expiry Status` (`Valid >30d`, `Expiring Soon <30d`, `Expired`), `Stock Status` (`In Stock`, `Low Stock`, `Out of Stock`).
- **Table Columns:** Checkbox, `Product / SKU` (with `/images/prod_*.jpg` thumbnail), `Category`, `Volume`, `Price / Cost`, `Expiry`, `Stock`, `Batch #`, `Status`, `Qty`.
- **Relationships:** Links to Warehouse batches, Sales Reports, and Create/Edit Product form.

### 4.5 Orders & Sales (`Orders.html`)
- **Nav Active:** `Orders`
- **Header & Buttons:** `Orders / سفارشات`, `+ New Order` (primary), `Bulk Dispatch / Assign to Driver`, `Print Invoices`, `Export`.
- **Status Tabs with Counts:** `All 1,284` | `Pending` | `Approved` | `Loading` | `Out for Delivery` | `Delivered` | `Returned` | `Cancelled`.
- **Filter Bar:** `Date Range`, `Customer`, `Visitor / Rep`, `Driver`, `Payment Status` (`Paid`, `Unpaid`, `Partial`), `Area`.
- **Table Columns:** `Order ID & Date`, `Customer & Area`, `Products` (thumbnail stack + count), `Total`, `Payment` badge, `Status` badge, `Rep / Driver` avatar, `Actions` (View Details, Edit, Print Invoice, Assign Driver, Confirm Delivery, Register Return, Cancel).

### 4.6 Customers (`Customers.html`)
- **Nav Active:** `Customers`
- **Header & Buttons:** `Customers / مشتریان`, `Add Customer`, `Bulk Import`, `WhatsApp / SMS Campaign`, `Export List`, `Map View`.
- **Filters:** `Search Name, Phone, or Code`, `Segment` (`VIP`, `Regular`, `New`, `At-Risk`), `Area`, `Sales Rep / Visitor`, `Balance Status` (`Debtor (Owes)`, `Creditor (Credit)`, `Clear ($0.00)`).
- **Table Columns:** `Customer / Shop`, `Phone / WhatsApp`, `Area`, `Visitor`, `Orders / Spent`, `Balance`, `Last Visit`, `Status`, `Actions`.
- **Slide-Over / Detail Panel:** Shows selected customer (`Majidi Mall Hypermarket`) credit limit, ledger summary, and quick actions.

### 4.7 Warehouse & Inventory (`Warehouse.html`)
- **Nav Active:** `Warehouse`
- **Sub-Navigation Tabs:** `Stock Overview` | `Stock In/Out` | `Transfers` | `Stock Count` | `Expiry & Batches` | `Warehouse Locations` (`NOT SPECIFIED` as separate route; rendered as tab).
- **Header & Controls:** Warehouse dropdown (`All Warehouses (3)`, `Main Hub — Erbil`, `Branch — Ankawa Depot`, `Branch — Sulaymaniyah`), `+ Stock Receipt (In)`, `+ Stock Issue (Out)`, `New Transfer`, `Start Stock Count`, `Print Barcode`.
- **KPI Cards (5):** Total Stock Value, Total Units, Low Stock Items, Expiring Soon (30 days), Expired Items.
- **Main Split:** `Live Stock Ledger` table (`Product / SKU`, `Warehouse`, `Batch / Expiry`, `On Hand`, `Res.`, `Avail.`, `Reorder Point` progress bar, `Actions`: Adjust, Transfer, View Movements) + `Replenish & Expiry Alerts` side panel (`Create PO` / `Transfer` buttons).

### 4.8 Procurement, Suppliers & GRN (`Suppliers.html`)
- **Nav Active:** `Warehouse`
- **Sub-Tabs:** `Purchase Orders` | `Suppliers Directory` | `Goods Receipts (GRN)` | `Supplier Bills & Returns`.
- **Header & Buttons:** `Procurement & Suppliers / خرید و تامین‌کنندگان`, `+ New Purchase Order`.
- **Table Columns:** `PO # / Date`, `Supplier`, `Destination`, `Receiving Progress` (bar), `Total Amount`, `Status`, `Actions` (Receive GRN, View, Print PO).

### 4.9 Accounting Overview (`AccountingOverview.html`)
- **Nav Active:** `Accounting`
- **Sub-Tabs:** `Overview` | `Receivables (AR)` | `Payables (AP)` | `Cash & Bank` | `Checks` | `Journal Vouchers` | `Expenses` | `Financial Statements`.
- **Header & Controls:** Fiscal Year selector (`FY 2026`, `FY 2025`, `FY 2024`), Date Range selector, `+ New Journal Voucher`, `+ Receive Payment`, `+ Pay Supplier`, `+ Record Expense`, `Reconcile Bank`, `Export Reports`.
- **KPI Cards (5):** Total Receivables, Total Payables, Cash & Bank Balance, Overdue Checks/Invoices, Net Profit.
- **Visualizations:** `Cash Flow (Inflow vs Outflow)` chart + `Receivables Aging` (`0-30`, `31-60`, `60+` days) infographic.
- **Table (`Recent Transactions & Vouchers`):** `Voucher / Date`, `Type`, `Party / Account`, `Description`, `Amount`, `Status`, `Quick Actions` (View, Print, Approve, Attach Receipt).

### 4.10 Financial Statements (`FinancialStatements.html`)
- **Nav Active:** `Accounting`
- **Sub-Tabs:** `Profit & Loss (P&L)` | `Balance Sheet` | `Cash Flow Statement` | `Trial Balance`.
- **Header & Controls:** Period selector (`FY 2026 YTD`, `Q4 2026`, `FY 2025 Full Year`), `Export PDF`, `Export Excel`.
- **Tables:**
  - P&L: `Account / Line Item`, `FY 2026 YTD`, `FY 2025 YTD`, `Variance`.
  - Balance Sheet: `Balance Sheet Account`, `As of Dec 18, 2026`.
  - Cash Flow: `Cash Flow Category`, `6-Month Net`.
  - Trial Balance: `Code & Account`, `Debit`, `Credit`.

### 4.11 Returns & Credit Notes (`ReturnsCredits.html`)
- **Nav Active:** `Orders`
- **Tabs:** `All Returns & Credits` | `Customer Returns (RMA)` | `Supplier Returns` | `Damaged / Quarantine`.
- **Header & Buttons:** `Returns & Credit Notes / مرجوعی و بستانکاری`, `+ New Customer Return`.
- **Table Columns:** `Return / CN #`, `Type & Party`, `Items & Reason`, `Disposition` (Restock vs Quarantine), `Credit / Refund`, `Status`, `Actions`.

### 4.12 Live Map & Online Fleet (`LiveMap.html`)
- **Nav Active:** `Live Map`
- **Layout:** Upper 65–70% full-width interactive map with live user pins (green = moving/online, amber = idle, gray = offline) + floating controls (`Search location or rep`, Role filter: `All | Visitors | Drivers | Admins`, `Satellite` toggle, Refresh, Fullscreen).
- **Bottom Panel (30–35% height):** Header `Online Now (14)` + status tabs (`All | Online | Idle | Offline`) + horizontal scrollable user cards (avatar, green dot, name, role badge, last update/area, WhatsApp, Call, History Route, Locate/Zoom buttons). Clicking a card centers the map on that user.

### 4.13 Historical Route (30 Days) (`RouteHistory.html`)
- **Nav Active:** `Route History`
- **Top Control Bar:** Rep dropdown with avatar (`Karwan Mohammed`, `Sara Ali`, etc.), Date/Range picker, notice badge `Exact GPS points are retained for 30 days`, `Play Route Animation`, `Export GPX/PDF`, `Compare Days`.
- **Main Layout:** Interactive polyline route map (65%) with timestamped markers, stop pins, start/end flags, dwell-time tooltips + Right/Bottom Panel with playback slider (`1x`, `2x`, `4x`), `Visited Places List` (customer, arrival, duration, order badge, WhatsApp/locate), and route summary KPIs.

### 4.14 Locations & Geography (`Locations.html`)
- **Nav Active:** `Locations`
- **Layout:** Split view — Left 40% hierarchical tree (`City -> Neighborhood/District -> Street -> Alley` with customer counts, assigned rep badge, and Edit/Add Child/Delete/View on Map buttons), Right 60% interactive map with breadcrumb (`Erbil > Ankawa > Main St > Alley 4`), boundary polygons, and customer density markers.
- **Header & Buttons:** `Geographic Hierarchy (Cities, Areas, Streets, Alleys)`, `+ Add City`, `+ Add Area/Neighborhood`, `+ Add Street`, `+ Add Alley`, `Import Geo Boundaries`, `Assign Visitors to Zone`.

### 4.15 Sales Representatives Performance (`SalesRepsPerformance.html`)
- **Nav Active:** `Sales & Reps`
- **Filters:** `Date Range`, `Region`, `Compare Period` toggle, `Export Report`, `Show All Team`.
- **Visualizations:** `Sales Comparison by Rep` bar chart + `Visit-to-Order Conversion Funnel`.
- **Table (`Sales Reps Leaderboard`):** `Rank`, `Sales Rep`, `Zone`, `Visits`, `Orders`, `Total Sales`, `Target Achievement`, `Commission`, `Return Rate`, `Action` (`WhatsApp`, `Call`).

### 4.16 Sales Reports (`SalesReports.html`)
- **Nav Active:** `Reports`
- **Product Selector Pills:** `Zagros Water 1.5L`, `Dara Kefir 500ml`, `Qandil Cold Brew`, `Hawler Olive Oil`, `VitaCore D3 + K2`.
- **Visualizations:** `Sales Trend (Daily Units)`, `Sales by Region / Zone`, `Sales by Rep / Visitor`, `Customer Type / Top Buyers`.
- **Table (`Recent Invoices & Orders`):** `Date`, `Customer`, `Visitor`, `Quantity`, `Unit Price`, `Discount`, `Total`, `Status`.

### 4.17 Users & Roles (`UsersRoles.html`)
- **Nav Active:** `Users`
- **Header & Buttons:** `Users & Permissions`, `+ Add User`, `Activity Audit Log`, `Export`.
- **Filter Tabs:** `All Users 42` | `Admins 4` | etc. + `Search users`.
- **Users Table:** `User`, `Role & Team`, `Phone & WhatsApp`, `Assigned Zone / Route`, `Presence`, `Status`, `Actions`.
- **Role Permission Matrix Table:** `ERP Module`, `View`, `Create`, `Edit`, `Delete`, `Approve` checkboxes.

### 4.18 System Settings (`Settings.html`)
- **Nav Active:** `Users`
- **Category Tabs:** `Company & Tax` | `Currency & Fiscal` | `Invoice & Barcodes` | `WhatsApp & SMS Gateway` | `GPS & Fleet Policies`.
- **Sections & Fields:**
  - `Organization Profile`: `Company Legal Name`, `Tax / VAT Registration #`, `HQ Phone`, `HQ City / Region`.
  - `Currency & Fiscal Rules`: `Base Ledger Currency` (`USD` / `IQD`), `Exchange Rate (1 USD to IQD)`, `Active Fiscal Year`, `Default Invoice Terms` (`Net 15 Days`, `COD`, `Net 30 Days`).
  - `GPS & Field Sales Policies`: `30-Day Exact GPS Retention` toggle, `Overdue AR Reminder (31+ Days)` toggle.

### 4.19 Global Command Palette (`CommandPalette.html`)
- **Nav Active:** `Dashboard`
- **Overlay Modal:** Centered `⌘K` search dialog over dimmed backdrop.
- **Filter Tabs:** `All` | `Navigation` | `Records` | `Quick Actions`.
- **Results:** Grouped list with keyboard shortcut hints (e.g., `G` `R` for Returns & Credit Notes), record previews (Orders, Customers, Invoices), and instant actions.

### 4.20 Notification Center (`NotificationCenter.html`)
- **Nav Active:** `Dashboard`
- **Header & Buttons:** `Notification Center / مرکز اعلان‌ها`, `Mark All as Read`, `Preferences`.
- **Filter Tabs:** `All (6)` | `Pending Approvals (2)` | `Stock & Expiry (2)` | `Payments & AR (1)` | `Fleet & GPS (1)`.
- **Cards:** Actionable notification rows with inline buttons (`Approve PO`, `View`, `Create PO`).

### 4.21 Create & Edit Transaction Forms (`CreateEditForms.html`)
- **Nav Active:** `Orders`
- **Tab Switcher (6 Forms):** `+ Sales Order` | `+ Product / SKU` | `+ Customer` | `+ Journal Voucher` | `+ Purchase Order / GRN` | `+ Receive / Pay`.
- **Key Features:**
  - **Sales Order:** Customer selector, Credit-limit warning banner, Rep, Warehouse, Payment Terms, interactive Line Items table (`Product & Batch`, `Avail.`, `Qty *`, `Unit Price`, `Discount %`, `Line Total`), `Save as Draft` / `Submit for Approval`.
  - **Product / SKU:** `Product Name *`, `SKU / Barcode *`, `Category *`, `Purchase Cost ($) *`, `Selling Price ($) *`, `Reorder Point (Units) *`.
  - **Customer:** `Shop / Pharmacy Name *`, `Phone / WhatsApp *`, `City / Neighborhood *`.
  - **Journal Voucher:** `GL Account`, `Debit ($)`, `Credit ($)` with live balanced check (`Debit === Credit`).
  - **PO / GRN & Receive / Pay:** Dedicated forms with `Issue Purchase Order`, `Save Product`, `Save Customer`, `Post Journal Voucher`.

### 4.22 Record Detail Page (`RecordDetail.html`)
- **Nav Active:** `Orders`
- **Header:** Breadcrumb (`Orders › ORD-2026-8842`), Status badge (`Out for Delivery`), Action buttons (`Confirm Delivery`, `Receive Payment`, `Print Invoice`, `Register Return`).
- **5-Step Status Stepper:** `1. Pending` → `2. Approved` → `3. Loading` → `4. Out for Delivery` → `5. Delivered`.
- **Split Layout (8/4):**
  - Left: `Order Line Items (3 SKUs)` table (`Product`, `Batch`, `Qty`, `Unit Price`, `Total`) + `Related ERP Transactions` cards (`INV-2026-4490`, `ISS-2026-1120`, `Karwan Hassan (Van #4)`).
  - Right: `Customer & Delivery` card (`Customer Ledger`, `Locate on Map`) + `Activity & Audit History` timeline.

### 4.23 Approval Workflows & Audit Trail (`ApprovalsAudit.html`)
- **Nav Active:** `Accounting`
- **Header & RBAC Simulator:** Role switcher (`Finance Director (L2 Full)`, `Branch Manager (L1 Only)`, `Field Sales Rep (Read-Only)`), `Export Audit Log`.
- **KPIs (4):** `Pending My Approval (7)`, `Total Value Awaiting ($64,850)`, `Approved Today (19)`, `Rejected / Returned (2)`.
- **Filter Pills (`.themed-card` container):** `All Queue (7)` | `Purchase Orders (2)` | `Supplier Payments (2)` | `Journal Vouchers (1)` | `Order Discounts (1)` | `Stock Adjustments (1)`.
- **Split Layout (8/4):** Left approval cards with 2-level chain (`Submitted` → `L1 Manager` → `L2 Director`) and `Approve L1/L2` / `Reject` buttons (disabled dynamically by RBAC role); Right `Immutable Audit Trail` with UTC timestamps and IP addresses.

### 4.24 Validation, Error & System States (`StatesValidation.html`)
- **Nav Active:** `Users`
- **Sections:**
  1. `Saved Views & Bulk Selection Bar` (`Overdue > 30d (14)`, `Erbil High-Value`, `+ Save Current Filter`, `3 Orders Selected` with `Assign Driver`, `Print Invoices`, `Cancel Selected`).
  2. `1. Form Validation & Duplicate Guard`: Duplicate phone warning banner + required field error styling (`border-color: var(--danger-text)` + error icon + `role="alert"`).
  3. `2. Destructive Confirmation Dialog`: Void Invoice `INV-2026-4490` with mandatory `Void Reason` input and `Confirm Void & Reverse GL` danger button.
  4. `3. Empty State & RBAC 403 Guard`: `No Matching Orders` (`Clear All Filters`) + `403 — Access Restricted` (`Request Access`).
  5. `4. Loading Skeleton & Sync Error`: `Sync Interrupted` retry banner + `animate-pulse` `.skeleton-bar` preview.

### 4.25 Mobile Field & Role Workspace (`MobileFieldApp.html`)
- **Viewport:** `390px` mobile-first.
- **Header:** Logo, `GPS Live` pill, RTL toggle, Menu button + 4-column Role Switcher (`Sales Rep` | `Driver` | `Warehouse` | `Manager`).
- **Role Panels:**
  - `Sales Rep`: Today's Route progress (`6 / 10 Visits Done`), `+ New Order`, next stop card (`Tigris Wholesale Mart`) with `Check In`, `Collect`, `Call`.
  - `Driver`: `Van #4 • 4 Drops Remaining`, `ORD-2026-8842` with `POD Signature` and `Navigate`.
  - `Warehouse`: `3 Orders Ready to Pick`, barcode scanner button, `Verify` pick item.
  - `Manager`: `3 Urgent Approvals` (`SLA < 2h`), `Approve` / `Reject` buttons.

### 4.26 Document Templates & Management (`DocumentTemplates.html`)
- **Nav Active:** `Accounting`
- **Controls:** Currency toggle (`USD ($)` | `IQD (د.ع)` | `Dual` at `1 USD = 1,310 IQD`), `Print` (`@media print` hides header/sidebars), `Download PDF`, `Email`, `Send WhatsApp`.
- **Template Switcher (6):** `Sales & Tax Invoice` | `Delivery Note & Receipt` | `Purchase Order & GRN` | `Payment & Journal Voucher` | `Customer / Supplier Statement` | `Credit & Debit Note`.
- **Split Layout (8/4):** Left A4 PDF-ready sheet with LifeDrop branding, Tax ID, SVG QR code, party details, line items table, totals, and signature/stamp blocks; Right `Numbering Sequences` (`INV-{YYYY}-####`, `PO-{YYYY}-####`, `JV-{YYYY}-####`, `CN-{YYYY}-####`) + `Revision & Delivery Log`.

### 4.27 Advanced Business Reports (`AdvancedReports.html`)
- **Nav Active:** `Reports`
- **Controls:** Currency selector (`USD ($)` / `IQD (د.ع)`), Period selector (`Q4 2026`, `December 2026`, `FY 2026`), `Export Excel`, `Export PDF`.
- **7 Report Tabs:** `Sales & Collection` | `Customer Aging` | `Inventory Valuation` | `Expiry & Batches` | `Sales Rep KPIs` | `Fleet & Delivery` | `Profitability`.
- **KPIs (4):** `Gross Invoiced Sales`, `Cash & Bank Collected`, `Inventory Asset Value`, `Net Gross Margin`.
- **Table:** `Territory / Segment`, `Invoiced`, `Collected`, `Outstanding AR`, `Gross Margin`, `Collection %`.

### 4.28 Integration Management (`Integrations.html`)
- **Nav Active:** `Users`
- **Header:** `Integration Management & Data Exchange`, `Test All Connections`.
- **4 Integration Cards:**
  1. `WhatsApp Business & SMS Gateway` (Meta Cloud API + Korek/Asiacell SMPP / Twilio).
  2. `GPS & Fleet Telemetry` (Traccar / Teltonika, 15s ping, 30-day retention).
  3. `Payment Gateways & Bank Feeds` (ZainCash, FastPay, QiCard, Cihan Bank SFTP).
  4. `Import / Export Center (Excel & CSV)` (Products/Prices, Customers/AR templates).
- **API & Webhooks Table:** `Integration Name`, `Key / Endpoint` (masked `ld_live_••••••••88a2`), `Scopes`, `Status` (`200 OK • 42ms`).

### 4.29 Business Intelligence (`BusinessIntelligence.html`)
- **Nav Active:** `Reports`
- **Filter Bar:** `Date Comparison`, `Territory`, `Customer Segment`, `Product Line`, `Run Query`.
- **Executive KPIs (4):** `Net Revenue (Dec vs Nov)`, `Average Order Value (AOV)`, `Days Sales Outstanding (DSO)`, `Return Rate %`.
- **Split Layout (4/8):** Left `Custom Report Builder` (`Group By`: `Territory` / `Product Line` / `Sales Rep` + Metric checkboxes); Right interactive horizontal bar chart (`Revenue & Margin Comparison`).

### 4.30 System-Wide Audit (`SystemAudit.html`)
- **Nav Active:** `Users`
- **KPIs (4):** `Total ERP Screens (31)`, `Cross-Module Flows (6 / 6)`, `Printable PDF Templates (6 Types)`, `Design & A11y Checks (CLEAN)`.
- **Matrix Table:** `Domain`, `Connected Screens`, `Workflow & RBAC`, `Status` (`Verified`).

---

## 5. Component Library

Canonical HTML implementations live in `/workspace/components/`:

| Component | File | Observed Variants & `data-component-id` | Key Tailwind / CSS Classes |
| :--- | :--- | :--- | :--- |
| **Badge** | `components/badge.html` | `badge-success`, `badge-warning`, `badge-error`, `badge-info`, `badge-numeric`, `badge-dot` | `rounded-full px-gutter-sm py-gutter-xs font-label text-label-sm`. Error badges MUST include `<span class="material-symbols-outlined text-[14px] text-danger">error</span>`. |
| **Button** | `components/button.html` | `button-primary`, `button-secondary`, `button-primary-disabled`, `button-icon`, `button-with-icon` | `rounded-md px-gutter-md py-gutter-sm font-label text-label-lg transition-colors duration-state-change`. Primary uses `.themed-cta`. |
| **Card** | `components/card.html` | `card-elevated`, `card-action`, `card-interactive` | `rounded-xl` or `rounded-2xl`, `border themed-border themed-card p-gutter-lg`. |
| **Input Field** | `components/input-field.html` | `input-field-text`, `input-field-error`, `input-field-icon` | `rounded-md border px-gutter-md py-gutter-sm font-body text-body-md`. Error state uses `aria-invalid="true"`, `border-danger`, and `role="alert"`. |
| **Table** | `components/table.html` | `table-selectable` (`table-standard`, `table-interactive` referenced in `DESIGN.md`) | `w-full text-start border-collapse`, `thead` with `bg-light-bg-elevated` / `.themed-elevated`, `divide-y`, `tabular-nums` on numbers. |

**Additional Reusable Components Derived from Screens:**
- `AppHeader` (Desktop 2-row sticky header + Mobile `h-14` header + `#mobile-slide-sheet`).
- `KpiCard` (Label, `headline-lg tabular-nums` value, delta indicator, 44×44px tinted icon well).
- `StatusStepper` (5-step horizontal order fulfillment bar).
- `ConfirmDialog` (Destructive action modal with mandatory audit reason input).
- `CommandPaletteModal` (`⌘K` global search & quick-navigation overlay).
- `DocumentPreviewSheet` (A4 printable container with `@media print` rules, QR SVG, and signature blocks).

---

## 6. Interaction & Functional Specifications

- **CRUD Operations:** All major entities (Orders, Products, Customers, Suppliers, POs, GRNs, JVs, Payments, Returns, Users) support creation/editing via `CreateEditForms.html` or slide-over drawers, reading via tables + `RecordDetail.html`, and voiding/cancelling via `ConfirmDialog` with mandatory audit reason.
- **Search & Filtering:** Global search (`⌘K` or header input) searches across Products, Customers, Orders, and Invoices. Module toolbars filter client/server-side by Date Range, Territory/Area, Rep, Driver, Payment Status, Stock/Expiry Status, and Balance Status.
- **Bulk Actions:** Select-all + row checkboxes in `table-selectable` reveal a contextual Bulk Action Bar (`3 Orders Selected` → `Assign Driver`, `Print Invoices`, `Cancel Selected`).
- **Form Validation:** Inline field-level validation (`aria-invalid="true"` + `role="alert"` with `error` icon), duplicate phone/SKU detection warning banners, credit-limit override warnings, and balanced Debit=Credit validation on Journal Vouchers.
- **Approval Workflows:** Threshold-driven routing (e.g., PO > $10,000 or Stock Write-off → L2 Finance Director; Discount > 5% → L1 Branch Manager). UI disables action buttons when the active user role lacks the required level.
- **Keyboard Shortcuts:** `⌘K` / `Ctrl+K` opens Command Palette; `G` + `R` jumps to Returns & Credit Notes (observed in `CommandPalette.html`). Additional shortcuts: `NOT SPECIFIED`.
- **Export, Import & Print:** Excel (`.xlsx`) and `.csv` import/export via `Integrations.html` and module toolbars; `@media print` CSS hides `<header>` and `.no-print` panels on `DocumentTemplates.html` for clean A4 PDF/print output.

---

## 7. Business Logic & Workflow Documentation

```mermaid
flowchart LR
    subgraph O2C["Order-to-Cash (O2C)"]
        O1["Create Order (Web / Mobile Rep)"] --> O2{"Credit Limit / Discount > 5%?"}
        O2 -- "Yes" --> O3["L1/L2 Approval Queue"]
        O2 -- "No" --> O4["Approved -> Warehouse Pick"]
        O3 -- "Approved" --> O4
        O4 --> O5["Driver Dispatch (Van #4)"]
        O5 --> O6["POD Signature -> Delivered"]
        O6 --> O7["Tax Invoice + QR -> AR Ledger"]
        O7 --> O8["Payment Collection -> GL Posted"]
    end
```

```mermaid
flowchart LR
    subgraph P2P["Procure-to-Pay (P2P)"]
        P1["Low Stock Alert (Warehouse)"] --> P2["Create Purchase Order"]
        P2 --> P3{"Total > $10,000?"}
        P3 -- "Yes" --> P4["L1 Manager -> L2 Finance Director"]
        P3 -- "No" --> P5["Issued to Supplier"]
        P4 -- "Approved" --> P5
        P5 --> P6["Goods Receipt Note (GRN) + Batch/Expiry"]
        P6 --> P7["3-Way Match (PO + GRN + Bill)"]
        P7 --> P8["Payment Voucher Released"]
    end
```

- **Inventory & Transfers:** Stock is tracked per Warehouse (`Main Hub — Erbil`, `Ankawa Depot`, `Sulaymaniyah`) and per Batch (`Batch #` + `Expiry Date`) with `On Hand`, `Reserved`, and `Available` (`On Hand - Reserved`) quantities.
- **Returns & Credit Notes:** Customer RMAs and Supplier Returns route through QA disposition (`Restock` vs `Damaged Quarantine`) before generating a Credit Note (`CN-{YYYY}-####`) or Debit Note.
- **Audit Logging:** Every approval, rejection, void, permission change, and document dispatch writes an immutable log entry with actor, role, UTC timestamp, and IP address.

---

## 8. Data Structures & Frontend Models

Fields marked **`[Observed]`** come directly from the screens; fields marked **`[Proposed]`** are recommended for backend/state integration.

```typescript
export type CurrencyCode = 'USD' | 'IQD';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemePalette = 'emerald' | 'ruby';
export type TextDirection = 'ltr' | 'rtl';

export interface User {
  id: string; // [Proposed]
  name: string; // [Observed] e.g. "Azad Kareem"
  initials: string; // [Observed] e.g. "AK"
  role: 'admin' | 'director' | 'manager' | 'rep' | 'driver' | 'warehouse'; // [Observed]
  phone: string; // [Observed]
  assignedZone?: string; // [Observed]
  presence: 'online' | 'idle' | 'offline'; // [Observed]
  status: 'active' | 'suspended'; // [Observed]
}

export interface Product {
  id: string; // [Proposed]
  sku: string; // [Observed] e.g. "LD-SAL-1000"
  name: string; // [Observed] e.g. "Isotonic Saline 1L"
  category: string; // [Observed]
  volume?: string; // [Observed] e.g. "1L", "500ml"
  imageUrl?: string; // [Observed]
  purchaseCostUsd: number; // [Observed]
  sellingPriceUsd: number; // [Observed]
  reorderPoint: number; // [Observed]
  onHand: number; // [Observed]
  reserved: number; // [Observed]
  available: number; // [Observed]
  batchNumber?: string; // [Observed] e.g. "B-2604A"
  expiryDate?: string; // [Observed]
}

export interface Customer {
  id: string; // [Proposed]
  code: string; // [Observed] e.g. "CUS-1042" / "AR-1012"
  name: string; // [Observed] e.g. "Tigris Wholesale Mart"
  phone: string; // [Observed]
  area: string; // [Observed] e.g. "Erbil • Empire District"
  segment: 'VIP' | 'Regular' | 'New' | 'At-Risk'; // [Observed]
  assignedRepId: string; // [Observed]
  creditLimitUsd: number; // [Observed]
  balanceUsd: number; // [Observed]
  lastVisitAt?: string; // [Observed]
  status: 'active' | 'suspended'; // [Observed]
}

export interface OrderItem {
  productId: string; // [Proposed]
  sku: string; // [Observed]
  productName: string; // [Observed]
  batchNumber: string; // [Observed]
  qty: number; // [Observed]
  unitPriceUsd: number; // [Observed]
  discountPercent: number; // [Observed]
  lineTotalUsd: number; // [Observed]
}

export interface Order {
  id: string; // [Observed] e.g. "ORD-2026-8842"
  createdAt: string; // [Observed]
  customerId: string; // [Observed]
  repId: string; // [Observed]
  driverId?: string; // [Observed]
  warehouseId: string; // [Observed]
  paymentTerms: 'COD' | 'Net 15' | 'Net 30'; // [Observed]
  paymentStatus: 'Paid' | 'Unpaid' | 'Partial'; // [Observed]
  status: 'Pending' | 'Approved' | 'Loading' | 'Out for Delivery' | 'Delivered' | 'Returned' | 'Cancelled'; // [Observed]
  items: OrderItem[]; // [Observed]
  totalUsd: number; // [Observed]
  invoiceId?: string; // [Observed] e.g. "INV-2026-4490"
}

export interface PurchaseOrder {
  id: string; // [Observed] e.g. "PO-2026-0918"
  date: string; // [Observed]
  supplierId: string; // [Observed]
  destinationWarehouse: string; // [Observed]
  receivingProgressPct: number; // [Observed]
  totalUsd: number; // [Observed]
  status: 'Draft' | 'Awaiting L1' | 'Awaiting L2' | 'Approved' | 'Partially Received' | 'Received'; // [Observed]
}

export interface JournalVoucherLine {
  glAccount: string; // [Observed] e.g. "5210 Inventory Loss"
  debitUsd: number; // [Observed]
  creditUsd: number; // [Observed]
}

export interface JournalVoucher {
  id: string; // [Observed] e.g. "JV-2026-0411"
  date: string; // [Observed]
  description: string; // [Observed]
  lines: JournalVoucherLine[]; // [Observed]
  status: 'Draft' | 'Pending' | 'Posted' | 'Rejected'; // [Observed]
}

export interface ReturnCreditNote {
  id: string; // [Observed] e.g. "CN-2026-0107"
  type: 'Customer RMA' | 'Supplier Return'; // [Observed]
  partyName: string; // [Observed]
  reason: string; // [Observed]
  disposition: 'Restock' | 'Damaged / Quarantine'; // [Observed]
  amountUsd: number; // [Observed]
  status: 'Pending' | 'Approved' | 'Settled'; // [Observed]
}

export interface FleetPing {
  userId: string; // [Observed]
  name: string; // [Observed]
  role: 'Visitor' | 'Driver' | 'Admin'; // [Observed]
  presence: 'online' | 'idle' | 'offline'; // [Observed]
  area: string; // [Observed]
  lat: number; // [Proposed]
  lng: number; // [Proposed]
  updatedAt: string; // [Observed]
}

export interface ApprovalRequest {
  id: string; // [Observed]
  category: 'po' | 'payment' | 'jv' | 'discount' | 'stock'; // [Observed]
  referenceId: string; // [Observed]
  requestedBy: string; // [Observed]
  amountUsd: number; // [Observed]
  requiredLevel: 1 | 2; // [Observed]
  status: 'Pending' | 'Approved' | 'Rejected'; // [Observed]
}

export interface NotificationItem {
  id: string; // [Proposed]
  category: 'approval' | 'stock' | 'payment' | 'fleet'; // [Observed]
  title: string; // [Observed]
  message: string; // [Observed]
  unread: boolean; // [Observed]
  createdAt: string; // [Observed]
  actionLabel?: string; // [Observed]
}
```

---

## 9. Financial & Regional Requirements

- **Dual Currency Support:** **USD (`$`)** and **IQD (`د.ع`)** are supported across `Settings.html`, `DocumentTemplates.html`, `AdvancedReports.html`, and `BusinessIntelligence.html`.
- **Exchange Rate Handling:** Observed fixed/configurable rate in `DocumentTemplates.html` and `AdvancedReports.html`: **`1 USD = 1,310 IQD`** (configurable in `Settings.html` under `Exchange Rate (1 USD to IQD)`).
- **Formatting & Precision:**
  - USD displays with 2 decimal places (`$9,420.00`) or whole dollars on KPIs (`$482,900`).
  - IQD displays as rounded integer with thousands separators + `IQD` suffix (`12,340,200 IQD`).
  - All financial numbers MUST use `tabular-nums`.
- **Fiscal Periods:** Observed fiscal years `FY 2026 (Jan 01 – Dec 31)`, `FY 2025`, `FY 2024`, and `Q4 2026 (Oct – Dec)`.
- **Tax Configuration:** Observed `Tax / VAT Registration #` in `Settings.html` (`IQ-99401288` on invoice) and `Tax / VAT (0% Medical Exempt)` line in `DocumentTemplates.html`. Statutory tax calculation rules beyond this are **`NOT SPECIFIED`**.
- **Time Zones:** Audit log timestamps display `UTC` (e.g., `10:42:18 UTC`). Local timezone conversion rules: **`NOT SPECIFIED`**.
- **Localization & RTL:** Bilingual headers (`Orders / سفارشات`, `Customers / مشتریان`, `Accounting Overview / حسابداری`) and `EN / LTR` ↔ `KU / RTL` toggle setting `dir="rtl"` on `<html>`. All CSS spacing MUST use logical properties (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`, `text-end`).

---

## 10. Document & Printing Templates

Specified in `DocumentTemplates.html`:
- **Supported Templates:**
  1. `TAX INVOICE` (`INV-2026-4490`) — Sales & Tax Invoice
  2. `DELIVERY NOTE & RECEIPT` (`DN-2026-2214`)
  3. `PURCHASE ORDER` (`PO-2026-0918`) & Goods Receipt Note (GRN)
  4. `PAYMENT VOUCHER` (`PV-2026-3081`) & Journal Voucher (`JV-{YYYY}-####`)
  5. `CUSTOMER STATEMENT` (`STM-2026-1042`) & Supplier Statement
  6. `CREDIT NOTE` (`CN-2026-0107`) & Debit Note
- **Print / PDF Layout:**
  - Company branding (`LifeDrop Distribution & Medical Supply LLC`, address, Tax ID, phone, email).
  - Embedded **SVG QR Verification Code** (56×56px).
  - Party & Reference metadata well (`themed-elevated`).
  - Line items table (`#`, `Description & Batch`, `Qty`, `Unit Price`, `Line Total`) with live `USD` / `IQD` / `Dual` conversion.
  - Signature & Stamp footer (`Prepared By` + `Customer / Receiver Stamp`).
  - `@media print` hides `<header>` and `.no-print` panels, forces `#FFFFFF` background and `#0F172A` ink.

---

## 11. Responsive Design Specifications

- **Desktop (`>= 1024px`, 1280px–1440px):** Full 2-row sticky top navigation bar, `max-w-[1440px]` centered container, 12-column grid layouts (`lg:grid-cols-12` split 8/4 or 4/8, `Locations.html` 40%/60% split), 4- or 5-column KPI strips.
- **Tablet (`768px – 1023px`):** `sm:grid-cols-2` KPI grids, horizontal scroll on wide data tables (`overflow-x-auto`), collapsing split panels to single column.
- **Mobile (`< 768px`, `390px` reference):**
  - `AppShellMobile.html` header (`h-14`) + full-width `#mobile-slide-sheet` 2-column module drawer.
  - `MobileFieldApp.html` 4-role switcher (`Sales Rep`, `Driver`, `Warehouse`, `Manager`) with thumb-friendly `h-10` action buttons (`Check In`, `Collect`, `Call`, `POD Signature`, `Navigate`, `Verify`, `Approve`/`Reject`).
  - `LiveMap.html` bottom fleet panel switches to responsive horizontal card scroll.

---

## 12. Technical Implementation Recommendations

- **Core Stack:** React 18+, TypeScript 5+, Vite, Tailwind CSS v3+ (importing `/workspace/tailwind.config.js` tokens and CSS variables from `DESIGN.md`).
- **Routing:** `react-router-dom` v6+ with a shared `<AppShell>` layout route rendering the Top Navigation Bar (Desktop) or Mobile Header/Drawer (`< 1024px`).
- **State Management:**
  - **Server State:** TanStack Query (`@tanstack/react-query`) for caching, background sync (`Synced` indicator), and optimistic approval/status mutations.
  - **Client UI State:** Zustand or React Context for Theme (`mode`, `palette`), Direction (`ltr`/`rtl`), Currency (`USD`/`IQD`/`DUAL`), Command Palette (`⌘K`), and Active RBAC Role.
- **Forms & Validation:** `react-hook-form` + `zod` schemas enforcing required fields, positive numeric limits, duplicate warnings, and `Debit === Credit` balance checks.
- **Charts & Maps:** Recharts or Apache ECharts for Cash Flow, Aging, and BI charts; Leaflet or Mapbox GL JS for `LiveMap`, `RouteHistory`, and `Locations`.
- **API & Auth Layer:** Typed Axios/Fetch client with JWT + RBAC route/action guards (`<PermissionGuard>` rendering the 403 state from `StatesValidation.html`).

---

## 13. Suggested Project Folder Structure

```text
src/
├── app/
│   ├── router.tsx
│   ├── providers.tsx          # Theme, RTL, Currency, QueryClient, Auth
│   └── AppShell.tsx           # TopNavDesktop + TopNavMobile (NO sidebars)
├── styles/
│   ├── tokens.css             # [data-mode] x [data-palette] CSS variables
│   └── print.css              # @media print A4 document rules
├── components/
│   ├── ui/                    # Badge, Button, Card, InputField, DataTable, ConfirmDialog
│   ├── feedback/              # EmptyState, Forbidden403, SkeletonLoader, SyncErrorBanner
│   ├── navigation/            # CommandPalette, NotificationCenter, ThemePopover
│   └── documents/             # PrintableDocumentSheet, QrCodeSvg, CurrencyAmount
├── features/
│   ├── dashboard/
│   ├── products/
│   ├── orders/                # OrdersList, OrderDetail360, ReturnsCredits
│   ├── customers/
│   ├── warehouse/             # WarehouseInventory, SuppliersProcurement
│   ├── accounting/            # AccountingOverview, FinancialStatements, ApprovalsAudit, DocumentTemplates
│   ├── fleet/                 # LiveMap, RouteHistory, LocationsHierarchy, SalesRepsPerformance
│   ├── reports/               # SalesReports, AdvancedReports, BusinessIntelligence
│   ├── admin/                 # UsersRoles, Settings, Integrations, SystemAudit
│   └── mobile/                # MobileFieldWorkspace (Rep, Driver, Warehouse, Manager)
├── hooks/                     # useTheme, useCurrency, useDirection, usePermissions
├── services/                  # Typed API clients
└── types/                     # TypeScript interfaces from Section 8
```

---

## 14. Implementation Roadmap

1. **Phase 1 — Foundation & Design System:** Configure `tailwind.config.js`, `tokens.css` (all 4 theme combinations), `Outfit`/`Inter`/`Vazirmatn` fonts, `AppShell` (Desktop + Mobile slide-down drawer), and `components/ui/*` + `components/feedback/*`.
2. **Phase 2 — Core Master Data & Forms:** Implement `Products`, `Customers`, `Suppliers`, `Locations`, and `CreateEditForms` with Zod validation and duplicate guards.
3. **Phase 3 — Sales, Warehouse & Fulfillment:** Implement `Orders`, `RecordDetail`, `ReturnsCredits`, `Warehouse`, and `MobileFieldApp` (Rep/Driver/Warehouse views).
4. **Phase 4 — Accounting, Approvals & Documents:** Implement `AccountingOverview`, `FinancialStatements`, `ApprovalsAudit` (L1/L2 + Audit Log), and `DocumentTemplates` (USD/IQD + Print/PDF + QR).
5. **Phase 5 — Fleet GPS, BI & Enterprise Admin:** Implement `LiveMap`, `RouteHistory`, `SalesRepsPerformance`, `SalesReports`, `AdvancedReports`, `BusinessIntelligence`, `CommandPalette`, `NotificationCenter`, `UsersRoles`, `Settings`, and `Integrations`.

---

## 15. Acceptance Criteria & Design Fidelity

Claude must verify the following before considering implementation complete:
1. **Zero Sidebars:** No left or right persistent sidebar exists on any desktop, tablet, or mobile screen.
2. **All 31 Screens Implemented:** Every screen listed in Section 1.3 and documented in Section 4 is routed and functional.
3. **4-Theme & RTL Parity:** Switching `Light`/`Dark` × `Emerald`/`Ruby` and `LTR`/`RTL` works seamlessly on every screen without contrast failures (`.themed-nav-active` always sits on `.themed-card`, never `.themed-elevated`).
4. **Typography & Tabular Numerals:** `Outfit` for headings, `Inter`/`Vazirmatn` for UI/RTL, and `tabular-nums` on all numeric/currency/date/SKU/phone values.
5. **Error Iconography:** All error/overdue/rejected/cancelled states pair `#DC2626` / `--danger-text` with an explicit Material Symbols icon (`error`, `warning`, `lock`, etc.).
6. **Print/PDF & Dual Currency:** All 6 document templates render cleanly in `@media print` and convert between `USD` and `IQD`.

---

## 16. Important Instructions for Claude

- **Primary Reference:** Treat `LIFEDROP_ERP_IMPLEMENTATION_GUIDE.md` alongside `/workspace/DESIGN.md` and `/workspace/screens/*` as the authoritative specification.
- **No Arbitrary Redesigns:** Do not simplify, omit, or restyle existing screens, tables, filters, or workflows. Preserve the exact LifeDrop visual identity and top-navigation architecture.
- **Reuse Shared Components:** Build from `src/components/ui/*` and `AppShell` rather than duplicating markup across modules.
- **No Guessing:** Where a backend detail or business rule is marked `NOT SPECIFIED`, expose a clean configuration hook or typed interface stub rather than inventing legal/tax logic.
- **Complete Coverage:** Implement all 31 screens—including detail views, forms, approvals, validation states, printable documents, BI builder, integrations, and the 390px mobile field workspace.
