# Geo-Track ERP — Consistency & State Specification

**Product:** Geo-Track by Pixeloo  
**Platform:** iOS / Android Mobile App (`390×844` baseline viewport)  
**Supported Locales:** English (`LTR`), Kurdish Sorani (`RTL`), Arabic (`RTL`), Persian (`RTL`)

---

## 1. RTL / LTR Mirroring Rules

All UI chrome and content containers use CSS/platform logical properties (`start` / `end`) so switching between English (`dir="ltr"`) and Kurdish Sorani, Arabic, or Persian (`dir="rtl"`) mirrors the layout automatically.

| Element / Behavior | LTR (`English`) | RTL (`Kurdish Sorani / Arabic / Persian`) |
| :--- | :--- | :--- |
| **Top App Bar Back Arrow** | Points left (`←`), anchored at `start` | Points right (`→` via `rtl:rotate-180`), anchored at `start` |
| **Bottom Navigation Bar** | Flows left-to-right (Tab 1 at left) | Flows right-to-left (Tab 1 at right) |
| **Card & List Alignment** | Text and badges align left-to-right (`text-start`) | Text and badges align right-to-left (`text-start`) |
| **Swipe-to-Action: Leading** | Swipe **Left** reveals leading actions | Swipe **Right** reveals leading actions |
| **Swipe-to-Action: Trailing** | Swipe **Right** reveals trailing actions | Swipe **Left** reveals trailing actions |
| **Map Controls (`My Location`, `Layers`, `Fit All`)** | Fixed physical **bottom-right** corner | Fixed physical **bottom-right** corner (never mirrored) |
| **Map Labels & Street Names** | Natural cartographic orientation | Natural cartographic orientation |
| **Numbers, Timers & Balances** | Always `tabular-nums`, LTR digit order (`02:18:45`) | Always `tabular-nums`, LTR digit order (`02:18:45`) |
| **Currency Formatting** | Adapts per locale (`1,650,000 IQD` / `$1,420.00`) | Adapts per locale (`1,650,000 د.ع` / `IQD` / `USD`) |

---

## 2. Mandatory Shift & GPS Rules (Visitor Role)

1. **Start Shift — Blocking GPS Permission:**
   - Tapping **Start Shift / دەستپێکردنی دەوام** checks OS location services and high-accuracy GPS permission.
   - If disabled or denied, a **blocking GPS Permission Modal** appears and **cannot be dismissed** until location permission is granted and GPS lock is acquired.
2. **Active Shift — Persistent Telemetry & Offline Resilience:**
   - While a shift is active, the Top App Bar and Shift Hero Card display a persistent **green GPS pulse dot** (`GPS Active`).
   - If cellular/Wi-Fi connectivity drops mid-shift, the slim amber **Offline Sync Banner** appears immediately below the Top App Bar:  
     `"Offline Mode – GPS queue active, data saved locally"`
   - The Visitor **continues logging visits, orders, collections, and GPS breadcrumbs** locally without ending or interrupting the shift.
3. **End Shift — Confirmation Sheet:**
   - Tapping **End Shift / کۆتاییهێنان بە دەوام** opens the **End Shift Confirmation Bottom Sheet**.
   - Displays shift summary metrics (`Duration`, `Visits completed / total`, `Orders`, `Collected IQD/USD`).
   - Requires a **mandatory closing note / odometer reading**, warns if GPS is currently off, and requires explicit tap on **Confirm End Shift**.

---

## 3. Swipe-to-Action Spec (Customer Card)

| Gesture | Direction (LTR / RTL) | Revealed Actions | Full-Swipe Behavior |
| :--- | :--- | :--- | :--- |
| **Leading Swipe** | LTR: **Left** / RTL: **Right** | 1. **Visit / زیارة** (Visit Purple `#6366F1`)<br>2. **Sell / بیع** (Success Green `#10B981`) | Triggers default primary action (**Visit Check-In**) with medium haptic feedback and a 5-second **Undo** snackbar. |
| **Trailing Swipe** | LTR: **Right** / RTL: **Left** | 1. **Collect / قبض** (Collect Teal `#059669`)<br>2. **Returns / المرجوعات** (Sky-Blue)<br>3. **More ⋯** (No-Sale reason & Customer 360 Profile) | Triggers default trailing action (**Collect**) with medium haptic feedback and a 5-second **Undo** snackbar. |

- Resting cards display a subtle `start`/`end` swipe hint chevron so field reps discover swipe actions without cluttering the card layout.

---

## 4. Offline & Sync States

### Top App Bar Cloud Indicator
- **Synced:** Green cloud-check icon (`cloud_done`, `#10B981`) — all local records reconciled with server.
- **Syncing:** Animated blue/primary sync spinner (`sync`, `#0F3D91`) — actively uploading queued GPS points, visits, and invoices.
- **Offline:** Amber cloud-off icon (`cloud_off`, `#F59E0B`) paired with the slim amber Offline Banner.

### Pending Queue Badges
- **More / Settings Tab (`Sync & Offline Status`):** Displays exact pending queue count (`0` when clear, amber/red badge `N` when records await upload).
- **Customer Cards:** Cards with locally saved offline visits, orders, or collections display a compact `"Pending Sync"` amber badge until reconciled.

---

## 5. Navigation Deep-Link Spec

- **Triggers:** Any **Navigate / مسیریابی** button on:
  - Customer Card (`Customers` tab)
  - Stop Card (`Today's Plan` on `Today` tab)
  - Bottom Sheet Card (`Customer Map` tab)
- **Behavior:** Launches the user's preferred external navigation app (**Google Maps**, **Waze**, or **Apple Maps**) with the customer's exact destination `Lat, Lng` coordinates pre-loaded for turn-by-turn routing.
- **Return Flow:** OS app-switcher / deep-link return banner brings the Visitor directly back to the active customer context inside **Geo-Track** without losing shift or draft invoice state.
