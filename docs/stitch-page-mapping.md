# نگاشت صفحه‌های Stitch به پنل وب (plan 5.144)

- منبع: `origin/claude/stitch-design-inputs` ← `docs/New_Desgin/stitch_lifedrop_erp_design_system_shell` (۳۱ پوشه، هر کدام `code.html` و `screen.png`)
- صفحه‌های پنل: `src/LifeDrop.Web/src/pages` و کامپوننت‌ها: `src/LifeDrop.Web/src/components`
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
| 10 | `enterprise_readiness_system_wide_audit_lifedrop_erp` | Enterprise Readiness & Audit | `AuditPage` + `ClientErrorsPage` | متوسط | |
| 11 | `executive_dashboard_lifedrop_erp` | Executive Dashboard | `HomePage` | متوسط | |
| 12 | `financial_statements_lifedrop_erp` | Financial Statements | `ReportsPage` | پایین | صورت‌های مالی در پنل فعلی صفحهٔ مستقل ندارد |
| 13 | `global_command_palette_k_lifedrop_erp` | Global Command Palette (⌘K) | **جدید** (در `Shell.tsx`) | — | جستجوی سراسری؛ در پنل فعلی نیست |
| 14 | `historical_route_30_days_lifedrop_erp` | Historical Route (30 Days) | `RouteHistoryPage` | بالا | |
| 15 | `integration_management_lifedrop_erp` | Integration Management | `PlatformPage` | پایین | |
| 16 | `live_map_online_fleet_lifedrop_erp` | Live Map & Online Fleet | `LiveMapPage` | بالا | |
| 17 | `locations_geography_lifedrop_erp` | Locations & Geography | `RegionsPage` + `PlacesPage` | متوسط | |
| 18 | `mobile_field_role_workspace_lifedrop_erp` | Mobile Field & Role Workspace | `VisitsPage` (موبایل) | پایین | اپ موبایل جداست؛ تصمیم: در این پنل وب بماند یا نه |
| 19 | `notification_center_lifedrop_erp` | Notification Center | `NotificationsPage` | بالا | |
| 20 | `orders_lifedrop_erp` | Orders | `OrdersPage` | بالا | |
| 21 | `procurement_suppliers_lifedrop_erp` | Procurement & Suppliers | **جدید** (`WholesalerPage` نزدیک است) | پایین | تأمین‌کنندگان در پنل فعلی نیست |
| 22 | `products_lifedrop_erp` | Products | `CatalogPage` | بالا | |
| 23 | `record_detail_ord_2026_8842_lifedrop_erp` | Record Detail (order) | `OrdersPage` (جزئیات سفارش) | متوسط | |
| 24 | `returns_credit_notes_lifedrop_erp` | Returns & Credit Notes | `ReturnsPage` | بالا | |
| 25 | `sales_reports_lifedrop_erp` | Sales Reports | `ReportsPage` | متوسط | |
| 26 | `sales_reps_performance_lifedrop_erp` | Visitors & Sales Reps Performance | `TargetsPage` + `TeamScoreboard` | متوسط | |
| 27 | `system_settings_lifedrop_erp` | System Settings | `AccountPage` | پایین | تنظیمات سیستم جدا از حساب کاربری است؛ بررسی شود |
| 28 | `theme_component_showcase` | Theme & Component Showcase | بدون صفحه (مرجع کامپوننت) | — | فقط مرجع توکن‌ها |
| 29 | `users_roles_lifedrop_erp` | Users & Roles | `UsersPage` + `RolesPanel` | بالا | |
| 30 | `validation_error_system_states_lifedrop_erp` | Validation, Error & System States | **جدید** (الگوی مشترک: خطا، خالی، بارگذاری) | — | الگوی کامپوننتی؛ در همهٔ صفحه‌ها استفاده می‌شود |
| 31 | `warehouse_inventory_lifedrop_erp` | Warehouse & Inventory | `WarehousePage` + `WarehousesPage` | بالا | |

## ۲. صفحه‌های پنل فعلی که در Stitch نیستند

بدون تغییر می‌مانند یا تصمیم جدا می‌خواهند:

- `LoginPage` (در Stitch نیست؛ فقط تم اعمال شده)
- `AlertsPage`، `FollowUpsPage`، `SamplesPage`، `TransfersPage`، `TargetsPage`، `DevicesPage`، `PlacesPage`، `WholesalerPage`، `WordingPage`، `MarketingPage`، `FeedbackPage`، `SuspendedPage`، `TvPage`، `CustomerFilePage`

## ۳. نتیجه برای برنامه

- ۲۶ صفحه نگاشت دارند (بعضی با اطمینان پایین).
- ۳ صفحهٔ جدید لازم است: Command Palette، Procurement & Suppliers، و الگوی Validation/Error/States.
- ۱ صفحه فقط مرجع است (Theme Showcase) و صفحهٔ پنل ندارد.
## ۴. تصمیم‌های مالک (ثبت‌شده)

1. صفحهٔ «Mobile Field & Role Workspace» در پنل وب می‌ماند؛ مالک به آن برای پایش میدانی و خطاها نیاز دارد.
2. «System Settings» جدا از `AccountPage` است.
3. «Integration Management» در منوی «تنظیمات» کنار «System Settings» قرار می‌گیرد (تصمیم من: تنظیمات یکپارچه‌سازی ذاتاً تنظیمات سیستم است، نه صفحهٔ جدا).

## ۵. پیشنهاد ساختار منو (هر گروه = یک منو، هر مورد = یک صفحه با تب‌ها)

مالک خواسته: موارد مرتبط کنار هم و زیر یک منو و یک صفحه باشند. ویرایش در پاپ‌آپ یا صفحهٔ جدا باشد، نه در کادر پایین صفحه.

| گروه منو | صفحه‌ها (تب‌ها) | صفحه‌های فعلی/منبع |
|---|---|---|
| داشبورد | خلاصهٔ مدیریتی، هشدارها | `HomePage`, `AlertsPage` |
| فروش | سفارش‌ها (جزئیات)، مرجوعی، پرداخت‌ها، کاتالوگ/محصولات | `OrdersPage`, `ReturnsPage`, `PaymentsPage`, `CatalogPage` |
| مشتریان | لیست مشتری؛ پرونده مشتری با تب‌های: مشخصات، سفارش‌ها، پرداخت، ویزیت، تاریخچه | `CustomersPage`, `CustomerFilePage` |
| میدان | نقشه زنده، مسیر ۳۰ روز، ویزیت‌ها، نمونه‌ها، پیگیری‌ها، حوزهٔ کاری موبایل | `LiveMapPage`, `RouteHistoryPage`, `VisitsPage`, `SamplesPage`, `FollowUpsPage` |
| انبار | موجودی، انبارها، انتقال‌ها، تأمین‌کنندگان (جدید) | `WarehousePage`, `WarehousesPage`, `TransfersPage`, `WholesalerPage` |
| گزارش‌ها | گزارش‌ها، گزارش‌های پیشرفته، سازندهٔ گزارش، صورت‌های مالی (جدید) | `ReportsPage`, `SavedReports` |
| سازمان | کاربران و نقش‌ها، مناطق و مکان‌ها، اهداف، پلتفرم | `UsersPage`, `RolesPanel`, `RegionsPage`, `PlacesPage`, `TargetsPage`, `PlatformPage` |
| تنظیمات | تنظیمات سیستم، یکپارچه‌سازی‌ها، قالب‌ها و متن، ممیزی و خطاها | `WordingPage`, `FormsPage`, `AuditPage`, `ClientErrorsPage` |
| حساب من | مشخصات و رمز | `AccountPage` |

قاعدهٔ ویرایش (پیشنهاد، نیاز به تأیید مالک): فرم کوتاه (تا حدود ۶ فیلد) در پاپ‌آپ؛ فرم بلند یا پرونده‌ای با چند بخش در صفحهٔ جدا با تب‌ها.

## ۶. سؤال‌های باز برای مالک

- آیا این ساختار منو (۹ گروه) را تأیید می‌کنی؟ اگر نه، کدام گروه را تغییر بدهم؟
- قاعدهٔ ویرایش (پاپ‌آپ برای فرم کوتاه، صفحهٔ جدا برای فرم بلند) درست است؟
- این تغییر بزرگ ناوبری را در چند PR جدا انجام بدهم (پیشنهاد: ۱. ناوبری و منو، ۲. داشبورد، ۳. پرونده مشتری و ویرایش‌ها، ۴. بقیهٔ صفحه‌ها)؟
