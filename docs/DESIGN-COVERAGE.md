# پوشش دیزاین: چه چیزی از راهنما ساخته شده (plan 5.144)

- **مبنا:** شاخهٔ `claude/project-thread-lwr7x1` (۲۰۲۶-۱۲-۲۸) که کارهای الف تا د و کمبودهای باقی‌مانده را یکجا دارد. با PR 322 وارد `main` شد.
- **راهنما:** `docs/specs/LIFEDROP_ERP_IMPLEMENTATION_GUIDE.md` (قالب‌ها در شاخهٔ `claude/stitch-design-inputs`)، بخش‌های ۲، ۳، ۴، ۵، ۶، ۱۰ و ۱۱.
- **مسیر فایل‌ها** نسبت به `src/LifeDrop.Web/src` است، مگر مسیر کامل نوشته شده باشد.
- **روش:** خواندن کد و `docs/api/openapi-v1.json`، و باز کردن همهٔ صفحه‌ها در مرورگر با دادهٔ ساختگی در عرض‌های ۳۹۰، ۷۶۸، ۱۰۲۴ و ۱۲۸۰ (هیچ صفحه‌ای پهن‌تر از نمایشگر نشد). با دادهٔ واقعی شرکت دیده نشده است.

| علامت | معنی |
|---|---|
| ✅ | ساخته شده و در کد مدرک دارد |
| 🟡 | ناقص: بخشی هست، کمبودش نوشته شده |
| ⏳ | ساخته نشده |
| ➖ | لازم نیست: تصمیم مالک چیز دیگری است، یا فقط مرجع است |

«—» در ستون آخر یعنی کار فقط ظاهری است و API نمی‌خواهد.

## خلاصه

| بخش | ردیف | ✅ | 🟡 | ⏳ | ➖ |
|---|---|---|---|---|---|
| ۲ ساختار برنامه | ۱۶ | ۱۴ | ۱ | ۰ | ۱ |
| ۳ رنگ، نوشته و فاصله | ۱۲ | ۹ | ۲ | ۰ | ۱ |
| ۴ صفحه‌ها | ۳۰ | ۳ | ۲۶ | ۰ | ۱ |
| ۵ اجزای مشترک | ۱۱ | ۱۱ | ۰ | ۰ | ۰ |
| ۶ رفتارها | ۷ | ۱ | ۶ | ۰ | ۰ |
| ۱۰ سندهای چاپی | ۱۲ | ۳ | ۷ | ۲ | ۰ |
| ۱۱ اندازه‌های صفحه | ۵ | ۴ | ۱ | ۰ | ۰ |
| **جمع** | **۹۳** | **۴۵** | **۴۳** | **۲** | **۳** |

## بخش ۲: ساختار برنامه

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۲.۱ بدون سایدبار، نوار بالای چسبان | ✅ | `components/Shell.tsx` (`sticky top-0`)، `components/Shell.test.tsx` | — |
| ۲.۱ قاب محتوای وسط‌چین با عرض محدود | ✅ عرض `100rem` است (۱۵۰۰px)، راهنما ۱۴۴۰px | `components/Shell.tsx` (`max-w-[100rem]`) | — |
| ۲.۲ لوگو و نام | ✅ | `components/Shell.tsx` (`Logo`) | — |
| ۲.۲ جستجوی سراسری در نوار بالا | ✅ صفحه، کار سریع، مشتری، محصول و ۱۰۰ سفارش آخر | `components/PageSearch.tsx`، `components/recordSearch.ts`، `TopBar.test.tsx` | موجود: `GET /customers?q`، `GET /products?q`. لازم: جستجو در `GET /orders` (پارامتر `q` یا شماره ندارد) |
| ۲.۲ دکمهٔ Quick Create | ✅ فقط کارهایی که نقش کاربر دارد | `components/Shell.tsx`، `App.tsx` (`quick`) | — |
| ۲.۲ نشان Synced | ✅ | `components/Connection.tsx` | — |
| ۲.۲ زنگ اعلان با عدد | ✅ هر ۶۰ ثانیه تازه می‌شود | `components/Shell.tsx`، `App.tsx` (`refreshUnread`) | موجود: `GET /notifications/unread-count` |
| ۲.۲ انتخاب تم | ✅ چهار تم و گزینهٔ «سیستم» | `components/ThemePicker.tsx`، `lib/theme.ts`، `lib/theme.test.ts` | — |
| ۲.۲ تغییر جهت RTL/LTR | ✅ جهت از زبان می‌آید، دکمهٔ جدا ندارد | `components/I18n.tsx` (`documentElement.dir`) | — |
| ۲.۲ آواتار و منوی کاربر | ✅ | `components/Shell.tsx` (`web.nav.user`) | — |
| ۲.۲ ردیف دوم: ۱۲ لینک ماژول | ➖ تصمیم مالک: ۹ گروه منو. ساخته شده است | `components/nav.ts` (`groups`)، `components/nav.test.ts` | — |
| ۲.۲ نشان صفحهٔ فعال | ✅ | `components/Shell.tsx` (`aria-current`، `data-active`)، `index.css` (`.nav-item`، `.page-tab`) | — |
| ۲.۳ نوار بالای موبایل | ✅ ارتفاع `h-16` است، راهنما `h-14` | `components/Shell.tsx` (`lg:hidden`) | — |
| ۲.۳ منوی موبایل زیر نوار، دو ستونی | ✅ | `components/Shell.tsx` (`max-lg:grid-cols-2`، `sheet`) | — |
| ۲.۳ وضعیت آنلاین، جهت و تم داخل منوی موبایل | 🟡 زبان و تم در منوی کاربر است، نه در منوی موبایل | `components/Shell.tsx`، `components/Connection.tsx` | — |
| ۲.۴ آدرس جدا برای هر صفحه | ✅ `#/orders` و مانند آن. تازه کردن مرورگر روی همان صفحه می‌ماند، دکمهٔ برگشت کار می‌کند، و صفحه‌ای که نقش ندارد «دسترسی ندارید» می‌دهد | `components/pageAddress.ts`، `App.tsx`، `TopBar.test.tsx` | — |

## بخش ۳: رنگ، نوشته و فاصله

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۳.۱ رنگ زمینه، کارت، خط و نوشته (روشن و تاریک) | ✅ مقدارها در حالت تاریک و سبز کاجی با راهنما یکی نیستند | `index.css` (`--color-slate-*`، `:root[data-mode="dark"]`، `.panel`) | — |
| ۳.۱ دو پالت برند | ➖ تصمیم مالک: پالت فعلی و سبز کاجی، نه Emerald و Ruby. ساخته شده است | `index.css` (`[data-palette="pine"]`)، `lib/theme.ts` | — |
| ۳.۱ قاعدهٔ کنتراست منوی فعال | ✅ نسبت محاسبه‌شده از کد رنگ‌ها در هر چهار تم از ۷٫۷ بیشتر است | `index.css` (`.nav-item[aria-current="page"]`: `brand-800` روی `brand-50`) | — |
| ۳.۱ رنگ وضعیت: موفق، هشدار، خطا، اطلاع | ✅ «اطلاع» آبی و نشان خطا با آیکون است | `components/Badge.tsx`، `components/PageHead.tsx` (`Status`) | — |
| ۳.۲ قلم‌ها | ✅ Outfit و Inter برای انگلیسی و ترکی، Vazirmatn برای کردی، عربی و فارسی. همه همراه پنل‌اند | `index.css` (`--font-sans`، `--font-heading`) | — |
| ۳.۲ آیکون‌ها | ✅ با مجموعهٔ lucide، نه Material Symbols | `components/nav.ts` (`lucide-react`) | — |
| ۳.۲ اندازه‌های نوشته | 🟡 اندازه‌ها نزدیک راهنما هستند ولی توکن نام‌دار ندارند | `index.css` (`html`، `h2`) | — |
| ۳.۲ عددهای هم‌عرض (tabular) | ✅ برای کل صفحه | `index.css` (`body`: `tabular-nums`) | — |
| ۳.۳ فاصله‌ها (gutter) | ✅ همان مقیاس ۸px با کلاس‌های Tailwind (`p-4` برابر `gutter-md`، `p-6` برابر `gutter-lg`). چون نوشتهٔ پایه ۱۵px است، اندازهٔ واقعی حدود ۶٪ کمتر است. نام `gutter-*` تعریف نشد | `index.css` (`@theme`) | — |
| ۳.۳ گردی گوشه‌ها | ✅ ۶، ۱۲، ۱۶، ۲۰ و ۲۴px | `index.css` (`--radius-*`) | — |
| ۳.۳ حرکت | 🟡 تغییر رنگ ۱۵۰ms و باز شدن پنجره ۲۲۰ms هست. بسته شدن پنجره حرکت ندارد | `index.css` (`surface-enter`، `prefers-reduced-motion`) | — |
| ۳.۳ حالت‌های hover، focus، غیرفعال و انتخاب‌شده | ✅ | `index.css` (`:focus-visible`، `button:disabled`، `.view-tab[aria-selected="true"]`) | — |

## بخش ۴: صفحه‌ها

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۴.۱ داشبورد مدیریت | 🟡 شاخص‌ها، نمودار ۷ روز، صف تأیید، محصولات پرفروش و نقشهٔ زنده هست. «سفارش خرید» نیست | `pages/DashboardPage.tsx`، `components/ApprovalQueue.tsx`، `components/LiveTeam.tsx`، `pages/DashboardPage.test.tsx` | موجود: `GET /reports/kpis`، `GET /reports/daily-cash`، `GET /live-map`. لازم: سفارش خرید |
| ۴.۲ پوسته و اسکلت بارگذاری | ✅ | `components/Shell.tsx`، `components/states.tsx` (`Skeleton`) | — |
| ۴.۳ نمایش تم‌ها و اجزا | ➖ فقط مرجع است. چهار تم در کد هست | `lib/theme.ts`، `docs/stitch-page-mapping.md` ردیف ۲۸ | — |
| ۴.۴ محصولات | 🟡 گالری و جدول، فیلتر تخصص، سازنده، موجودی (با «موجودی کم») و انقضا، تیک ردیف، خروجی CSV، و موجودی هر انبار با بچ‌ها در جزئیات هست. نیست: حجم، ورود فایل، چاپ بارکد | `pages/CatalogPage.tsx`، `pages/productView.test.ts`، `pages/CatalogGallery.test.tsx` | موجود: `GET /products`، `GET /warehouses/stock`، `GET /warehouses/expiring`. لازم: حجم، بهای خرید، ورود گروهی محصول، بارکد |
| ۴.۵ سفارش‌ها | 🟡 تب وضعیت، فیلتر مشتری (از سرور)، جستجو و فیلتر پرداخت، تاریخ، فروشنده و راننده (فقط بین ردیف‌های بارشده، و صفحه همین را می‌نویسد)، ستون پرداخت و راننده، کار گروهی، چاپ یک یا چند فاکتور و رسید تحویل هست. نیست: تعداد کنار تب‌ها، عکس محصول در فهرست، سپردن گروهی به راننده | `pages/OrdersPage.tsx`، `components/DocumentSheet.tsx`، `pages/OrdersList.test.tsx` | موجود: `GET /orders?status`، `GET /orders?customerId`، `GET /orders/export`. لازم: تعداد هر وضعیت، فیلتر تاریخ، فروشنده، راننده و پرداخت در `GET /orders`، تخصیص گروهی راننده |
| ۴.۶ مشتریان | 🟡 شاخص‌ها، تب‌ها، فیلتر، پنل کناری، پرونده و خروجی CSV هست. نیست: فیلتر و ستون مانده، ستون خرید و آخرین ویزیت، سقف اعتبار، ورود گروهی غیر از پزشکان | `pages/CustomersPage.tsx`، `components/CustomerQuickView.tsx`، `pages/CustomerFilePage.tsx`، `pages/CustomersPage.test.tsx` | موجود: `GET /customers`، `GET /customers/{customerId}/balance`، `POST /customers/import-doctors`. لازم: مانده، خرید و آخرین ویزیت در فهرست، سقف اعتبار |
| ۴.۷ انبار و موجودی | 🟡 پنج تب، موجودی، رزرو، حد کم، حرکت‌ها، انقضا و انتقال هست. نیست: ارزش پولی، نوار حد سفارش، چاپ بارکد | `pages/OrdersPage.tsx` (`WarehousesPage`)، `components/WarehouseStock.tsx`، `components/StockMovements.tsx`، `components/ExpiringStock.tsx`، `pages/TransfersPage.tsx` | موجود: `GET /warehouses/stock`، `GET /warehouses/movements`، `GET /warehouses/expiring`، `POST /transfers`. لازم: ارزش موجودی، رسید ورود کالا، سفارش خرید |
| ۴.۸ خرید و تأمین‌کنندگان | ✅ تأمین‌کننده، سفارش و تأیید، رسید با بچ، فاکتور، مرجوعی و بهای کالا (۵.۱۵۱ تا ۵.۱۵۷). چاپ برگه‌ها با ۵.۱۶۷ | `pages/PurchasingPage.tsx` | — |
| ۴.۹ نمای حسابداری | 🟡 همه واقعی است جز چک، که ساخته نمی‌شود | `pages/AccountingPage.tsx`، `pages/JournalsPage.tsx`، `pages/AccountsPage.tsx`، `components/DailyCash.tsx` | موجود: `GET /payments`، `GET /reports/daily-cash`، `GET /customers/{customerId}/statement`. لازم: جمع طلب‌ها، سن بدهی، پرداختنی، تطبیق بانک، چک، هزینه |
| ۴.۱۰ صورت‌های مالی | ✅ هر چهار صورت واقعی است (۵.۱۴۹، ۵.۱۶۵)، با چاپ و Excel | `pages/StatementsPage.tsx`، `components/statementLines.ts`، `components/TrialBalance.tsx` | موجود: `GET /reports/profit-loss`، `/reports/balance-sheet`، `/reports/cash-flow`، `/reports/trial-balance` |
| ۴.۱۱ مرجوعی و برگ بستانکاری | 🟡 شاخص‌ها، تب کالای خراب، جستجو، ستون کالا، دلیل و مقصد، چاپ برگ بستانکاری و «بیشتر» هست. مرجوعی به تأمین‌کننده فقط در صفحهٔ خرید و «در حال ساخت» است | `pages/ReturnsPage.tsx`، `pages/Returns.test.tsx`، `pages/OrdersList.test.tsx` | موجود: `GET /returns`، `GET /returns/damaged`، `POST /returns/{returnId}/approve`. لازم: مرجوعی تأمین‌کننده |
| ۴.۱۲ نقشهٔ زنده | 🟡 جستجو، فیلتر نقش (برای کسی که کاربران را می‌بیند)، تب‌ها، کارت هر نفر، WhatsApp، تماس، مسیر و تمام‌صفحه هست. نیست: نقشهٔ ماهواره‌ای و حالت بی‌حرکت | `pages/LiveMapPage.tsx`، `components/mapPins.ts`، `pages/LiveMap.test.tsx` | موجود: `GET /live-map`، `GET /customers/map`. لازم: نقش و حالت بی‌حرکت در پاسخ، منبع تصویر ماهواره‌ای |
| ۴.۱۳ مسیر گذشته | 🟡 پخش ۱×، ۲× و ۴×، توقف‌ها و ویزیت‌ها، خروجی GPX، چاپ/PDF (با طرح مسیر، بدون نقشهٔ خیابان) و مقایسهٔ روزها هست. نیست: سفارش‌های روی مسیر. نگهداری ۹۰ روز است، راهنما ۳۰ روز | `pages/RouteHistoryPage.tsx`، `components/routeSheet.ts`، `pages/routeSummary.ts`، `pages/routeSummary.test.ts` | موجود: `GET /tracking/history`، `GET /tracking/days`. لازم: سفارش‌ها در پاسخ مسیر |
| ۴.۱۴ مکان‌ها | 🟡 تب استان‌ها، سطح‌ها، افزودن، ادغام، ورود و خروج فایل، و نقشهٔ مشتریان هر مکان با تعدادشان (تا ۱۰۰۰) کنار فهرست هست. نیست: مرز محله‌ها، تعداد مشتری در هر ردیف | `pages/PlacesPage.tsx`، `components/PlaceMap.tsx`، `components/ProvincesPanel.tsx`، `pages/RegionsPage.tsx` | موجود: `GET /places`، `POST /places/import`، `GET /customers/map`. لازم: مرز مکان، تعداد مشتری |
| ۴.۱۵ عملکرد فروشندگان | 🟡 جدول شاخص‌ها، امتیاز تیم، اهداف و مقایسهٔ ماه‌ها در دو صفحه پخش است؛ نمودار مقایسه با رتبه و مرحله‌های ویزیت تا تحویل هم هست. نیست: کمیسیون | `pages/ReportsPage.tsx`، `components/TeamScoreboard.tsx`، `components/TeamCompare.tsx`، `components/KpiCompareView.tsx`، `pages/TargetsPage.tsx` | موجود: `GET /reports/kpis`، `GET /reports/kpi-compare`، `GET /targets`. لازم: کمیسیون |
| ۴.۱۶ گزارش فروش | 🟡 فروش بر اساس انبار، شهر و استان، و خروجی CSV هست. نیست: نمودار روند، انتخاب محصول، خریداران برتر، جدول فاکتورها. چیدمان با کار ج است | `pages/ReportsPage.tsx`، `components/SalesByPlace.tsx`، `pages/ReportsMoney.test.tsx` | موجود: `GET /reports/sales`، `GET /orders/export`. لازم: فروش روزانهٔ هر محصول (اکنون فقط از خروجی سفارش‌ها) |
| ۴.۱۷ کاربران و نقش‌ها | 🟡 تب نقش‌ها، جستجو، فیلتر نقش، خروجی، همهٔ دسترسی‌ها و جدول مقایسهٔ نقش‌ها هست. نیست: آنلاین بودن (فقط تعداد ورودهای باز) | `pages/UsersPage.tsx`، `components/RolesPanel.tsx`، `pages/OrdersList.test.tsx` | موجود: `GET /users`، `GET /roles`، `GET /permissions`، `GET /audit-logs` |
| ۴.۱۸ تنظیمات سیستم | 🟡 شرکت، نرخ ارز، سال مالی (۵.۱۴۷)، هشدار شیفت و وضعیت پیام‌ها واقعی‌اند؛ بقیه «در حال ساخت» | `pages/SystemSettingsPage.tsx`، `pages/AccountingSettings.tsx` | موجود: `GET /settings/shift-alerts`، `/company-config/{code}` (فقط خواندن، در openapi نیست)، `/accounting/*` (۵.۱۴۷). لازم: مالیات، شرایط پرداخت، تنظیم فاکتور، GPS |
| ۴.۱۹ پنجرهٔ فرمان Ctrl+K | 🟡 صفحه‌ها، کارهای سریع، رکوردها، تب‌های فیلتر و میان‌بر حرفی هست. سفارش فقط بین ۱۰۰ تای آخر جستجو می‌شود | `components/PageSearch.tsx`، `TopBar.test.tsx` | موجود: `GET /customers?q`، `GET /products?q`. لازم: جستجوی متنی سفارش و فاکتور |
| ۴.۲۰ مرکز اعلان‌ها | 🟡 تب‌های دسته با تعداد، دکمهٔ کار، نشان خوانده‌نشده و پیوند تلگرام هست. تنظیم نوع اعلان نیست | `pages/NotificationsPage.tsx`، `pages/Panel.test.tsx` | موجود: `GET /notifications`، `POST /notifications/read-all`. لازم: تنظیمات اعلان هر کاربر |
| ۴.۲۱ فرم‌های ثبت و ویرایش | 🟡 سفارش، محصول، مشتری، پرداخت و سند حسابداری هست. سفارش خرید و رسید هم هست. هشدار سقف اعتبار هم هست (۵.۱۶۴). نیست: پیش‌نویس سفارش | `pages/OrdersPage.tsx` (`NewOrderForm`)، `pages/CatalogPage.tsx`، `components/NewCustomerForm.tsx`، `pages/PaymentsPage.tsx`، `components/Modal.tsx` (`FormModal`) | موجود: `POST /orders`، `POST /products`، `POST /customers`، `POST /payments`. لازم: خرید، سقف اعتبار، پیش‌نویس |
| ۴.۲۲ صفحهٔ جزئیات سفارش | ✅ در پنجرهٔ شناور: نوار مراحل، قلم‌ها، پرداخت، سندهای مرتبط، جای مشتری روی نقشه، تاریخچه و چاپ فاکتور و رسید | `pages/OrdersPage.tsx` (`OrderDetails`)، `components/OrderRelated.tsx`، `components/OrderStages.tsx` | موجود: `GET /orders/{orderId}` (با `history`)، `POST /payments`، `POST /returns` |
| ۴.۲۳ تأییدها و گزارش رویدادها | ✅ صف تأیید، تأیید دومرحله‌ای و سقف (۵.۱۶۳) و رویدادها در یک صفحه | `pages/ApprovalsPage.tsx`، `pages/AuditPage.tsx` | موجود: `GET /customer-approvals`، `GET /returns?status`، `GET /payments?status`، `GET /audit-logs`. `GET /approvals`، `/approval-rules`. لازم: IP در رویدادها |
| ۴.۲۴ خطاها و حالت‌های سیستم | 🟡 حالت خالی، دسترسی ندارید، اسکلت، خطای بارگذاری، قطع اتصال، انتخاب گروهی و تأیید با دلیل هست. نمای ذخیره‌شده نیست | `components/states.tsx`، `components/ask.tsx`، `components/selection.tsx` | لازم: نمای ذخیره‌شدهٔ جدول |
| ۴.۲۵ میز کار میدانی | 🟡 چهار نقش با دادهٔ موجود؛ ثبت ورود، امضا و اسکن در وب نیست | `pages/MobileFieldPage.tsx` | موجود: `GET /visit-plan`، `GET /deliveries`، `GET /warehouse/orders`، `GET /customer-approvals`. لازم: امضای تحویل |
| ۴.۲۶ قالب سندها | 🟡 یازده سند چاپ می‌شود (۵.۱۶۷)؛ ذخیرهٔ قالب و ارسال «در حال ساخت» | `pages/DocumentsPage.tsx`، `components/DocumentSheet.tsx` | موجود: `GET /orders/{orderId}`، `GET /payments/{paymentId}`، `GET /customers/{customerId}/statement`، `GET /returns/{returnId}`. لازم: ذخیرهٔ قالب، ارسال |
| ۴.۲۷ گزارش‌های پیشرفته | ✅ فروش، سن بدهی، ارزش انبار، انقضا، فروشنده، تحویل و سود (۵.۱۶۶). تحویل به‌موقع نیست، چون سفارش ساعت قول داده‌شده ندارد | `pages/AdvancedReportsPage.tsx` | موجود: `GET /reports/sales`، `/warehouses/expiring`، `/reports/kpis`، `/reports/receivables-ageing`، `/reports/stock-value`، `/reports/profitability` |
| ۴.۲۸ یکپارچه‌سازی‌ها | 🟡 وضعیت WhatsApp و ورود و خروج فایل واقعی‌اند؛ بقیه «در حال ساخت» | `pages/IntegrationsPage.tsx` | موجود: `GET /marketing/status`. لازم: SMS، درگاه و بانک، کلید API، webhook |
| ۴.۲۹ هوش تجاری | ✅ مقایسهٔ دوره‌ها، حاشیهٔ سود، روزهای وصول، گزارش دلخواه و گزارش‌های ذخیره‌شده | `pages/BiPage.tsx` | موجود: `GET /reports/kpi-compare`، `GET /saved-reports`، `GET /reports/profitability` |
| ۴.۳۰ بازبینی کل سیستم | ✅ همهٔ صفحه‌ها، گردش‌های کار و سندهای چاپی با وضعیت واقعی. عبارت «CLEAN» و «Verified» راهنما نیامد، چون چیزی آن را نمی‌سنجد | `pages/SystemOverviewPage.tsx`، `TopBar.test.tsx` | — (در راهنما جدول وضعیت خود دیزاین است، نه دادهٔ شرکت) |

## بخش ۵: اجزای مشترک

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| Badge | ✅ | `components/Badge.tsx` | — |
| Button | ✅ اصلی، ساده، آیکونی، با آیکون و غیرفعال | `index.css` (`.tool-button`، `.icon-button`، `button:disabled`)، `components/PageHead.tsx` (`AddButton`) | — |
| Card | ✅ ساده و قابل کلیک | `index.css` (`.panel`، `.tile`، `button.kpi-card`) | — |
| Input Field | ✅ نام بالای فیلد و خطا زیر همان فیلد: پس از ترک فیلد و هنگام فرستادن فرم | `components/Field.tsx`، `components/fieldCheck.ts`، `components/ask.tsx` | — |
| Table | ✅ ظاهر یکسان، تیک ردیف و «انتخاب همه» در مشتری، سفارش، پرداخت و محصول | `index.css` (`.table-scroll`)، `components/selection.tsx` | — |
| AppHeader | ✅ | `components/Shell.tsx` | — |
| KpiCard | ✅ | `components/KpiCard.tsx` | — |
| StatusStepper | ✅ | `components/OrderStages.tsx` | موجود: `history` در `GET /orders/{orderId}` |
| ConfirmDialog با دلیل اجباری | ✅ هیچ پنجرهٔ مرورگر نمانده | `components/ask.tsx`، `components/ask.test.tsx` | موجود: دلیل را همین API‌ها می‌گیرند |
| CommandPaletteModal | ✅ | `components/PageSearch.tsx` | مثل ردیف ۴.۱۹ |
| DocumentPreviewSheet | ✅ | `components/DocumentSheet.tsx` | مثل ردیف ۴.۲۶ |

## بخش ۶: رفتارها

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ثبت، ویرایش و لغو رکوردها | 🟡 سفارش، محصول، مشتری، پرداخت، مرجوعی، کاربر سند حسابداری، تأمین‌کننده و خرید هست | `components/Modal.tsx` (`FormModal`)، `components/CustomerDetailsEditor.tsx` | لازم: تأمین‌کننده، خرید |
| جستجو و فیلتر | 🟡 همهٔ فهرست‌های اصلی فیلتر دارند. فیلترهای سفارش بجز وضعیت و مشتری فقط ردیف‌های بارشده را می‌بینند | `pages/OrdersPage.tsx` (`filterOrders`)، `components/CustomerFilterBar.tsx`، `pages/CatalogPage.tsx` | لازم: فیلترهای بیشتر در `GET /orders` |
| کار گروهی روی ردیف‌ها | 🟡 مشتری: مالک و اولویت؛ سفارش: لغو، چاپ و CSV؛ پرداخت: تأیید؛ محصول: CSV | `components/selection.tsx` | موجود: `PUT /customers/owner`، `PUT /customers/priority`. لازم: endpoint گروهی و سپردن به راننده |
| بررسی فرم | 🟡 خطای هر فیلد زیر خودش و خطای سرور بالای فرم می‌آید و کد تکراری پیام روشن دارد. هشدار تلفن تکراری و هشدار اعتبار نیست | `api/admin.ts` (`DUPLICATE_CODE`)، `pages/moneyInput.ts` | لازم: بررسی تلفن تکراری، سقف اعتبار |
| گردش تأیید بر اساس سقف | 🟡 تأیید یک‌مرحله‌ای با دسترسی هست. سقف مبلغ و مرحلهٔ دوم نیست | `components/ApprovalQueue.tsx`، `pages/DashboardPage.test.tsx` | لازم: سقف‌ها و زنجیرهٔ دو مرحله‌ای |
| میان‌برهای صفحه‌کلید | ✅ `Ctrl+K`، و `G` سپس یک حرف برای ۱۷ صفحه (حرف کنار نام صفحه در Ctrl+K نوشته شده) | `components/nav.ts` (`pageKeys`)، `components/Shell.tsx`، `components/Shell.test.tsx` | — |
| خروجی، ورود و چاپ | 🟡 خروجی CSV، ورود مکان و پزشک، چاپ پنج سند، گزارش ویزیت و سفارش مذخر هست. فایل `.xlsx` و ورود محصول نیست | `components/csv.ts`، `components/OrdersExport.tsx`، `components/DoctorImport.tsx`، `components/VisitListReport.tsx` (`printVisits`)، `pages/WholesalerPage.tsx` | موجود: `GET /orders/export`، `POST /places/import`، `POST /customers/import-doctors`. لازم: ورود محصول |

## بخش ۱۰: سندهای چاپی

پنج سند از دادهٔ واقعی چاپ می‌شوند: صفحهٔ «قالب سندها»، و فاکتور، رسید و برگ بستانکاری از صفحهٔ سفارش و مرجوعی هم.

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| فاکتور فروش | 🟡 چاپ می‌شود؛ مالیات و شمارهٔ مالیاتی ندارد | `components/documentData.ts` (`invoiceSheet`) | موجود: `GET /orders/{orderId}` (`invoiceNumber`). لازم: مالیات و شمارهٔ مالیاتی |
| رسید تحویل | 🟡 چاپ می‌شود؛ امضای دیجیتال ندارد | `components/documentData.ts` (`deliverySheet`) | موجود: `delivery` در `GET /orders/{orderId}`. لازم: امضا |
| سفارش خرید و رسید کالا | 🟡 ثبت و دیدن هست؛ چاپ نیست (۵.۱۶۷) | `components/PurchaseOrders.tsx`، `components/GoodsReceipts.tsx` | لازم: همه |
| سند پرداخت و سند حسابداری | ✅ سند پرداخت و سند حسابداری چاپ می‌شوند (۵.۱۶۷) | `components/documentData.ts` (`paymentSheet`، `supplierPaymentSheet`، `journalSheet`) | موجود: `GET /payments/{paymentId}`، `GET /accounting/journals/{id}` |
| صورتحساب مشتری و تأمین‌کننده | 🟡 صورتحساب مشتری چاپ می‌شود؛ تأمین‌کننده نیست | `components/documentData.ts` (`statementSheet`) | موجود: `GET /customers/{customerId}/statement`. لازم: تأمین‌کننده |
| برگ بستانکاری و بدهکاری | 🟡 برگ بستانکاری چاپ می‌شود، از صفحهٔ مرجوعی هم؛ برگ بدهکاری نیست | `components/documentData.ts` (`creditSheet`) | موجود: `GET /returns/{returnId}`. لازم: برگ بدهکاری |
| سربرگ و مشخصات شرکت | 🟡 نام شرکت هست؛ نشانی و شمارهٔ مالیاتی نیست | `components/DocumentSheet.tsx` | لازم: نشانی، شمارهٔ مالیاتی، تلفن و ایمیل شرکت |
| کد QR | ⏳ QR فقط برای لینک دعوت شرکت هست | `components/inviteLinks.ts`، `pages/PlatformPage.tsx` | لازم: نشانی برای بررسی سند |
| بخش طرف حساب و مرجع | ✅ کد، نام و شمارهٔ مرجع؛ نشانی و تلفن مشتری در فاکتور و رسید تحویل | `components/documentData.ts` | موجود: `delivery` در `GET /orders/{orderId}` |
| جدول قلم‌ها با USD، IQD و دوگانه | 🟡 جدول هست، با همان یک ارز سفارش | `components/documentData.ts` | لازم: نرخ ارز |
| جای امضا و مهر | ✅ | `components/DocumentSheet.tsx` | — |
| قواعد چاپ (`@media print`) | ✅ A4، سفید با نوشتهٔ تیره در هر تم، هر سند در یک صفحه | `index.css` (`@media print`)، `components/printDocument.ts` | — |

## بخش ۱۱: اندازه‌های صفحه

هر ۴۳ صفحهٔ منو و اعلان‌ها در چهار عرض ۳۹۰، ۷۶۸، ۱۰۲۴ و ۱۲۸۰ با دادهٔ ساختگی باز شد.

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| دسکتاپ (از ۱۰۲۴px) | ✅ نوار دو ردیفه، شبکهٔ ۱۲ ستونی داشبورد و تقسیم ۴۰/۶۰ مکان‌ها (از ۱۲۸۰px) | `components/Shell.tsx`، `pages/DashboardPage.tsx` (`lg:grid-cols-12`)، `pages/PlacesPage.tsx` | — |
| تبلت (۷۶۸ تا ۱۰۲۳px) | ✅ شاخص‌ها دو ستونی، جدول داخل قاب خودش می‌لغزد | `pages/DashboardPage.tsx` (`sm:grid-cols-2`)، `index.css` (`.table-scroll`) | — |
| موبایل: نوار و منوی دو ستونی | ✅ | `components/Shell.tsx` (`max-lg:grid-cols-2`) | — |
| موبایل: میز کار چهار نقش | 🟡 مثل ردیف ۴.۲۵ | `pages/MobileFieldPage.tsx` | مثل ردیف ۴.۲۵ |
| موبایل: کارت‌های افقی نقشهٔ زنده | ✅ | `pages/LiveMapPage.tsx`، `index.css` (`.person-cards`) | موجود: `GET /live-map` |

## چه مانده است

**بدون API تازه ساخته می‌شود، ولی هنوز نیست:** حرکت بسته شدن پنجره، توکن نام‌دار برای اندازهٔ نوشته، زبان و تم داخل منوی موبایل (اکنون در منوی کاربر)، عکس محصول در فهرست سفارش‌ها، خروجی `.xlsx`.

**API می‌خواهد:** ستون آخر جدول‌ها؛ فهرست کامل در `docs/PLANNED-FEATURES.md`.
