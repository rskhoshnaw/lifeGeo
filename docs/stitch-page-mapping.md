# نگاشت صفحه‌های Stitch به پنل وب (plan 5.144)

- منبع: `origin/claude/stitch-design-inputs` ← `docs/New_Desgin/stitch_lifedrop_erp_design_system_shell` (۳۱ پوشه، هر کدام `code.html` و `screen.png`)
- صفحه‌های پنل: `src/LifeDrop.Web/src/pages` و کامپوننت‌ها: `src/LifeDrop.Web/src/components`
- **صفحه‌های بدون backend:** `docs/PLANNED-FEATURES.md`
- **وضعیت:** پیش‌نویس بر اساس عنوان هر صفحهٔ Stitch و نام صفحه‌های پنل. هنوز `screen.png` و `code.html` هیچ‌کدام بازبینی نشده‌اند. ستون «اطمینان» این را نشان می‌دهد؛ قبل از بازطراحی هر صفحه باید بازبینی شود.
- «نزدیک» یعنی صفحهٔ پنل وظیفهٔ مشابه دارد ولی نام و محتوایش یکی نیست. «جدید» یعنی در پنل فعلی معادلی ندارد.

## ۱. نگاشت ۳۱ صفحه

| # | پوشهٔ Stitch | عنوان Stitch | صفحهٔ پنل پیشنهادی | اطمینان | یادداشت |
|---|---|---|---|---|---|
| 1 | `accounting_overview_lifedrop_erp` | Accounting Overview | `PaymentsPage` | پایین | حسابداری در پنل صفحهٔ مستقل ندارد؛ نزدیک‌ترین `PaymentsPage` است |
| 2 | `advanced_business_reports_lifedrop_erp` | Advanced Business Reports | `ReportsPage` | متوسط | گزارش‌های پیشرفته؛ `SalesByPlace`، `VisitCountsReport`، `KpiCompareView` را هم بررسی کن |
| 3 | `application_shell_mobile_drawer` | Mobile Application Shell | `components/Shell.tsx` (حالت موبایل) | بالا | ساختار ناوبری موبایل |
| 4 | `application_shell_skeleton_dashboard_desktop` | Application Shell (Desktop) | `components/Shell.tsx` + `HomePage` | بالا | حذف سایدبار و نوار بالا؛ PR جدا |
| 5 | `approval_workflows_audit_trail_lifedrop_erp` | Approval Workflows & Audit Trail | `AuditPage` | متوسط | تأییدها در `AlertsPage` هم هست؛ بررسی شود |
| 6 | `business_intelligence_custom_report_builder_lifedrop_erp` | BI & Custom Report Builder | `ReportsPage` + `SavedReports` | متوسط | سازندهٔ گزارش |
| 7 | `create_edit_transaction_forms_lifedrop_erp` | Create & Edit Forms Hub | `FormsPage` | بالا | |
| 8 | `customers_lifedrop_erp` | Customers | `CustomersPage` | بالا | |
| 9 | `document_templates_management_lifedrop_erp` | Document Templates | `FormsPage` | پایین | شاید `WordingPage` هم مرتبط باشد |
| 10 | `enterprise_readiness_system_wide_audit_lifedrop_erp` | Enterprise Readiness & Audit | `SystemOverviewPage` | بالا | ساخته شد: صفحه‌ها، گردش‌های کار و سندها با وضعیت واقعی |
| 11 | `executive_dashboard_lifedrop_erp` | Executive Dashboard | `HomePage` | متوسط | |
| 12 | `financial_statements_lifedrop_erp` | Financial Statements | `ReportsPage` | پایین | صورت‌های مالی در پنل فعلی صفحهٔ مستقل ندارد |
| 13 | `global_command_palette_k_lifedrop_erp` | Global Command Palette (⌘K) | `PageSearch.tsx`، `recordSearch.ts` | — | ساخته شد: صفحه، کار سریع، مشتری، محصول و ۱۰۰ سفارش آخر؛ فاکتور و جستجوی کامل سفارش API ندارند |
| 14 | `historical_route_30_days_lifedrop_erp` | Historical Route (30 Days) | `RouteHistoryPage` | بالا | ساخته شد؛ خروجی PDF نیست |
| 15 | `integration_management_lifedrop_erp` | Integration Management | `PlatformPage` | پایین | |
| 16 | `live_map_online_fleet_lifedrop_erp` | Live Map & Online Fleet | `LiveMapPage` | بالا | ساخته شد؛ تصویر ماهواره‌ای نیست |
| 17 | `locations_geography_lifedrop_erp` | Locations & Geography | `RegionsPage` + `PlacesPage` | متوسط | |
| 18 | `mobile_field_role_workspace_lifedrop_erp` | Mobile Field & Role Workspace | `VisitsPage` (موبایل) | پایین | اپ موبایل جداست؛ تصمیم: در این پنل وب بماند یا نه |
| 19 | `notification_center_lifedrop_erp` | Notification Center | `NotificationsPage` | بالا | ساخته شد؛ تنظیم نوع اعلان API ندارد |
| 20 | `orders_lifedrop_erp` | Orders | `OrdersPage` | بالا | ساخته شد؛ تعداد کنار تب‌ها API ندارد |
| 21 | `procurement_suppliers_lifedrop_erp` | Procurement & Suppliers | **جدید** (`WholesalerPage` نزدیک است) | پایین | تأمین‌کنندگان در پنل فعلی نیست |
| 22 | `products_lifedrop_erp` | Products | `CatalogPage` | بالا | ساخته شد؛ بهای خرید، حجم و بارکد API ندارد |
| 23 | `record_detail_ord_2026_8842_lifedrop_erp` | Record Detail (order) | `OrdersPage` (جزئیات سفارش) | متوسط | |
| 24 | `returns_credit_notes_lifedrop_erp` | Returns & Credit Notes | `ReturnsPage` | بالا | ساخته شد؛ مرجوعی تأمین‌کننده API ندارد |
| 25 | `sales_reports_lifedrop_erp` | Sales Reports | `ReportsPage` | متوسط | |
| 26 | `sales_reps_performance_lifedrop_erp` | Visitors & Sales Reps Performance | `TargetsPage` + `TeamScoreboard` | متوسط | |
| 27 | `system_settings_lifedrop_erp` | System Settings | `AccountPage` | پایین | تنظیمات سیستم جدا از حساب کاربری است؛ بررسی شود |
| 28 | `theme_component_showcase` | Theme & Component Showcase | بدون صفحه (مرجع کامپوننت) | — | فقط مرجع توکن‌ها |
| 29 | `users_roles_lifedrop_erp` | Users & Roles | `UsersPage` + `RolesPanel` | بالا | |
| 30 | `validation_error_system_states_lifedrop_erp` | Validation, Error & System States | `states.tsx`، `ask.tsx`، `Connection.tsx` | — | ساخته شد؛ در صفحه‌هایی که با `LoadState` کار می‌کنند. بقیه: `docs/PLANNED-FEATURES.md` |
| 31 | `warehouse_inventory_lifedrop_erp` | Warehouse & Inventory | `WarehousePage` + `WarehousesPage` | بالا | |

## ۲. صفحه‌های پنل فعلی که در Stitch نیستند

`LoginPage`، `AlertsPage`، `FollowUpsPage`، `SamplesPage`، `TransfersPage`، `DevicesPage`، `WholesalerPage`، `WordingPage`، `MarketingPage`، `FeedbackPage`، `SuspendedPage`، `TvPage`، `CustomerFilePage`

## ۳. نتیجه برای برنامه

- ۲۷ صفحه به صفحهٔ موجود نگاشت دارند (بعضی با اطمینان پایین).
- ۳ مورد جدید است: Command Palette، Procurement & Suppliers، الگوی Validation/Error/States.
- ۱ صفحه فقط مرجع است (Theme Showcase).

## ۴. تصمیم‌های مالک (ثبت‌شده)

1. صفحهٔ «Mobile Field & Role Workspace» در پنل وب می‌ماند؛ مالک به آن برای پایش میدانی و خطاها نیاز دارد.
2. «System Settings» جدا از `AccountPage` است.
3. «Integration Management» در منوی «تنظیمات» کنار «System Settings» قرار می‌گیرد (تصمیم من: تنظیمات یکپارچه‌سازی ذاتاً تنظیمات سیستم است، نه صفحهٔ جدا).

## ۵. ساختار منو (اجرا شد: `src/LifeDrop.Web/src/components/nav.ts`)

بدون سایدبار: گروه‌ها در نوار بالا، و صفحه‌های هر گروه به شکل تب بالای همان صفحه. «حساب من»، زبان، تم (چهار تم و «سیستم») و خروج در منوی کاربر است. جستجوی Ctrl+K، ساخت سریع و نشان «همگام» در نوار بالا هستند.

| گروه | صفحه‌ها |
|---|---|
| داشبورد | خانه، صف تأییدها*، هشدارها، نمایش دیواری |
| فروش | سفارش‌ها، مرجوعی‌ها، سفارش‌های مذخر، محصولات |
| مشتریان | مشتریان (و پروندهٔ مشتری)، پیام‌های بازاریابی |
| میدان | نقشهٔ زنده، ویزیت‌ها، مسیر، پیگیری‌ها، نمونه‌ها، میز کار میدانی* |
| انبار | انبار (کار روزانه)، انبارها، انتقال‌ها، خرید و تأمین‌کنندگان* |
| حسابداری | نمای حسابداری*، پرداخت‌ها، نقد و نسیهٔ روزانه (قبلاً ته صفحهٔ انبارها بود)، صورت‌های مالی*، قالب سندها* |
| گزارش‌ها | گزارش‌ها، گزارش‌های پیشرفته*، هوش تجاری* |
| سازمان | کاربران، مناطق و تیم‌ها، مکان‌ها، اهداف، دستگاه‌ها، شرکت‌ها |
| تنظیمات | تنظیمات سیستم*، یکپارچه‌سازی‌ها*، فرم‌های ویزیت، واژگان، گزارش رویدادها، خطاهای اتصال، بازخوردها |

\* صفحه‌های «در حال ساخت» (`docs/PLANNED-FEATURES.md`).

قاعدهٔ ویرایش (تأیید مالک ۲۰۲۶-۱۲-۲۸): فرم کوتاه در پاپ‌آپ (`components/Modal.tsx`)، فرم بلند در صفحهٔ جدا با تب.

## ۶. وضعیت حسابداری

- **هست:** حساب مشتری (`customer_ledger`): تثبیت فاکتور، تعدیل تحویل، مرجوعی، پرداخت و بازپرداخت خودکار ثبت می‌شوند؛ مانده، صورتحساب و گزارش نقد و نسیه. انبار: حرکت‌ها و بچ‌ها فقط **تعدادی** ثبت می‌شوند.
- **نیست:** هزینه‌ها، تأمین‌کننده و خرید، قیمت تمام‌شده و ارزش پولی انبار، سند حسابداری، سود و زیان و ترازنامه. صفحه‌های ۱، ۱۲ و ۲۱ Stitch بدون API جدید قابل ساخت کامل نیستند.

## ۷. مراحل

**آنچه در قالب گزارش‌ها و هشدارها هست ولی API ندارد و ساخته نشد (کار «ج»):** سود ناخالص، موجودی و درصد مرجوعی یک محصول، روند روزانهٔ فروش یک محصول، سن بدهی، ارزش انبار، سهم خریداران بر اساس نوع مشتری، خروجی PDF همهٔ گزارش‌ها (فقط گزارش ویزیت‌ها چاپ دارد)؛ در هشدارها: تعداد روی هر تب، «همه را دیده‌شده کن» و تنظیم اعلان‌ها.

1. ناوبری، تم‌ها، پایهٔ پاپ‌آپ — ساخته شد؛ کمبودها نسبت به راهنما در `docs/NEXT-CHAT-PROMPTS.md` (پرامپت ۲)
2. داشبورد — ساخته شد (بدون «سفارش خرید»، «موجودی بانک» و «درصد هدف پولی»؛ API ندارند)
3. صفحهٔ مشتریان، پروندهٔ مشتری و ویرایش‌ها در پاپ‌آپ یا صفحهٔ جدا — ساخته شد (بدون سقف اعتبار، جمع طلب‌ها و ستون‌های مانده، خرید و آخرین ویزیت در فهرست؛ API ندارند)
4. بقیهٔ صفحه‌ها — بخش اول ساخته شد: جدول‌ها و فیلدهای همهٔ صفحه‌ها، و پاپ‌آپ در سفارش، پرداخت، مرجوعی، نمونه، پیگیری، انتقال، ویزیت، کاربر، محصول، انبار، بازاریابی و شرکت‌ها. بخش دوم، کار «ج» ساخته شد: گزارش‌ها (شش تب: خلاصه، فروش، ویزیت‌ها، تیم، مقایسهٔ ماه‌ها، گزارش‌های ذخیره‌شده؛ §۴.۱۶ و §۴.۲۷ راهنما)، هشدارها (کارت با رنگ و کلمهٔ اهمیت؛ §۴.۲۰)، فرم‌ها، واژگان و بازخورد. کار «ب» ساخته شد: چیدمان انبارها (۵ تب)، مکان‌ها (تب استان‌ها، ویرایش در پاپ‌آپ)، مناطق و تیم‌ها (کارت تیم)، اهداف (شاخص و نوار تحقق)، دستگاه‌ها (تب وضعیت) و نقش‌ها (تب در صفحهٔ کاربران). ساخته نشد چون API ندارد: ارزش پولی انبار، نقشهٔ مرز مناطق و تعداد مشتری هر مکان. منو و صفحهٔ ۱۰ امکان برنامه‌ریزی‌شده ساخته شد (۲۰۲۶-۱۲-۲۸).
5. الگوهای مشترک (کار «د») — ساخته شد؛ فهرست و کمبودها: `docs/PLANNED-FEATURES.md`، «الگوهای مشترک»
