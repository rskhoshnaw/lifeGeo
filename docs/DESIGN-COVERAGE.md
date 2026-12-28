# پوشش دیزاین: چه چیزی از راهنما ساخته شده (plan 5.144)

- **مبنا:** کد `main` در کامیت `7c30e5f` (۲۰۲۶-۱۲-۲۸، بعد از PR 321). فقط چیزی که merge شده حساب شده است.
- **راهنما:** `lifedrop_erp_implementation_guide.md` در شاخهٔ `claude/stitch-design-inputs`، بخش‌های ۲، ۳، ۴، ۵، ۶، ۱۰ و ۱۱.
- **کارهای الف تا د پرامپت ۲ هنوز merge نشده‌اند.** هر چه به آن‌ها وابسته است «ساخته نشده» یا «ناقص» است. بعد از merge هر کار، ردیف‌هایش به‌روز شود.
- **مسیر فایل‌ها** نسبت به `src/LifeDrop.Web/src` است، مگر مسیر کامل نوشته شده باشد.
- **روش:** خواندن کد و `docs/api/openapi-v1.json`. صفحه‌ها برای این سند در مرورگر باز نشدند و کنار `screen.png` گذاشته نشدند.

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
| ۲ ساختار برنامه | ۱۶ | ۸ | ۵ | ۲ | ۱ |
| ۳ رنگ، نوشته و فاصله | ۱۲ | ۵ | ۶ | ۰ | ۱ |
| ۴ صفحه‌ها | ۳۰ | ۰ | ۱۸ | ۱۱ | ۱ |
| ۵ اجزای مشترک | ۱۱ | ۳ | ۵ | ۳ | ۰ |
| ۶ رفتارها | ۷ | ۰ | ۷ | ۰ | ۰ |
| ۱۰ سندهای چاپی | ۱۲ | ۰ | ۱ | ۱۱ | ۰ |
| ۱۱ اندازه‌های صفحه | ۵ | ۲ | ۱ | ۲ | ۰ |
| **جمع** | **۹۳** | **۱۸** | **۴۳** | **۲۹** | **۳** |

## بخش ۲: ساختار برنامه

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۲.۱ بدون سایدبار، نوار بالای چسبان | ✅ | `components/Shell.tsx` (`sticky top-0`)، `components/Shell.test.tsx` | — |
| ۲.۱ قاب محتوای وسط‌چین با عرض محدود | ✅ عرض `100rem` است (۱۵۰۰px)، راهنما ۱۴۴۰px | `components/Shell.tsx` (`max-w-[100rem]`) | — |
| ۲.۲ لوگو و نام | ✅ | `components/Shell.tsx` (`Logo`) | — |
| ۲.۲ جستجوی سراسری در نوار بالا | 🟡 فقط نام صفحه‌ها را پیدا می‌کند، نه مشتری، سفارش و محصول (کار د) | `components/PageSearch.tsx` | موجود: `GET /customers?q`، `GET /products?q`. لازم: جستجو در `GET /orders` (پارامتر `q` یا شماره ندارد) |
| ۲.۲ دکمهٔ Quick Create | ⏳ کار د | در `components/Shell.tsx` نیست | — (فرم‌ها موجودند) |
| ۲.۲ نشان Synced | ⏳ کار د. فقط داشبورد ساعت آخرین به‌روزرسانی را دارد | `pages/DashboardPage.tsx` (`web.tv.updated`) | — |
| ۲.۲ زنگ اعلان با عدد | ✅ هر ۶۰ ثانیه تازه می‌شود | `components/Shell.tsx`، `App.tsx` (`refreshUnread`) | موجود: `GET /notifications/unread-count` |
| ۲.۲ انتخاب تم | 🟡 چهار تم هست، گزینهٔ System نیست (کار د) | `components/ThemePicker.tsx`، `lib/theme.ts`، `lib/theme.test.ts` | — |
| ۲.۲ تغییر جهت RTL/LTR | ✅ جهت از زبان می‌آید، دکمهٔ جدا ندارد | `components/I18n.tsx` (`documentElement.dir`) | — |
| ۲.۲ آواتار و منوی کاربر | ✅ | `components/Shell.tsx` (`web.nav.user`) | — |
| ۲.۲ ردیف دوم: ۱۲ لینک ماژول | ➖ تصمیم مالک: ۹ گروه منو. ساخته شده است | `components/nav.ts` (`groups`)، `components/nav.test.ts` | — |
| ۲.۲ نشان صفحهٔ فعال | ✅ | `components/Shell.tsx` (`aria-current`، `data-active`)، `index.css` (`.nav-item`، `.page-tab`) | — |
| ۲.۳ نوار بالای موبایل | 🟡 دکمهٔ Quick Create ندارد. ارتفاع `h-16` است، راهنما `h-14` | `components/Shell.tsx` (`lg:hidden`) | — |
| ۲.۳ منوی موبایل زیر نوار، دو ستونی | ✅ | `components/Shell.tsx` (`max-lg:grid-cols-2`، `sheet`) | — |
| ۲.۳ وضعیت آنلاین، جهت و تم داخل منوی موبایل | 🟡 زبان و تم در منوی کاربر است، وضعیت اتصال نیست | `components/Shell.tsx` | — |
| ۲.۴ آدرس جدا برای هر صفحه | 🟡 فقط پروندهٔ مشتری آدرس دارد (`#/customer/<id>`). بقیه با تازه کردن مرورگر به خانه برمی‌گردند. در کارهای الف تا د نیامده است | `App.tsx` (`customerIdFromHash`، `setTabState`) | — |

## بخش ۳: رنگ، نوشته و فاصله

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۳.۱ رنگ زمینه، کارت، خط و نوشته (روشن و تاریک) | ✅ مقدارها در حالت تاریک و سبز کاجی با راهنما یکی نیستند | `index.css` (`--color-slate-*`، `:root[data-mode="dark"]`، `.panel`) | — |
| ۳.۱ دو پالت برند | ➖ تصمیم مالک: پالت فعلی و سبز کاجی، نه Emerald و Ruby. ساخته شده است | `index.css` (`[data-palette="pine"]`)، `lib/theme.ts` | — |
| ۳.۱ قاعدهٔ کنتراست منوی فعال | ✅ نسبت محاسبه‌شده از کد رنگ‌ها در هر چهار تم از ۷٫۷ بیشتر است | `index.css` (`.nav-item[aria-current="page"]`: `brand-800` روی `brand-50`) | — |
| ۳.۱ رنگ وضعیت: موفق، هشدار، خطا، اطلاع | 🟡 «اطلاع» خاکستری است، نه آبی | `components/Badge.tsx`، `components/PageHead.tsx` (`Status`) | — |
| ۳.۲ قلم‌ها | 🟡 همه‌جا Vazirmatn است. Outfit و Inter برای انگلیسی نیستند | `index.css` (`--font-sans`) | — |
| ۳.۲ آیکون‌ها | ✅ با مجموعهٔ lucide، نه Material Symbols | `components/nav.ts` (`lucide-react`) | — |
| ۳.۲ اندازه‌های نوشته | 🟡 توکن‌های نام‌دار راهنما تعریف نشده‌اند | `index.css` (`html`، `h2`) | — |
| ۳.۲ عددهای هم‌عرض (tabular) | ✅ برای کل صفحه | `index.css` (`body`: `tabular-nums`) | — |
| ۳.۳ فاصله‌ها (gutter) | 🟡 مقیاس پیش‌فرض Tailwind است، توکن `gutter-*` نیست | `index.css` (`@theme`) | — |
| ۳.۳ گردی گوشه‌ها | 🟡 سه اندازهٔ ۶، ۱۰ و ۱۶px. راهنما ۶ تا ۲۴px دارد | `index.css` (`--radius-sm/md/lg`) | — |
| ۳.۳ حرکت | 🟡 تغییر رنگ ۱۲۰ms هست. باز و بسته شدن پنجره حرکت ندارد | `index.css` (`transition`، `prefers-reduced-motion`) | — |
| ۳.۳ حالت‌های hover، focus، غیرفعال و انتخاب‌شده | ✅ | `index.css` (`:focus-visible`، `button:disabled`، `.view-tab[aria-selected="true"]`) | — |

## بخش ۴: صفحه‌ها

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ۴.۱ داشبورد مدیریت | 🟡 شاخص‌ها، نمودار ۷ روز، صف تأیید، محصولات پرفروش و نقشهٔ زنده هست. «سفارش خرید» نیست | `pages/DashboardPage.tsx`، `components/ApprovalQueue.tsx`، `components/LiveTeam.tsx`، `pages/DashboardPage.test.tsx` | موجود: `GET /reports/kpis`، `GET /reports/daily-cash`، `GET /live-map`. لازم: سفارش خرید |
| ۴.۲ پوسته و اسکلت بارگذاری | 🟡 پوسته هست، اسکلت بارگذاری نیست (کار د) | `components/Shell.tsx`، `components/useLoad.ts` (حالت بارگذاری ندارد) | — |
| ۴.۳ نمایش تم‌ها و اجزا | ➖ فقط مرجع است. چهار تم در کد هست | `lib/theme.ts`، `docs/stitch-page-mapping.md` ردیف ۲۸ | — |
| ۴.۴ محصولات | 🟡 گالری و جدول، فیلتر تخصص، سازنده و موجودی، و فرم هست. نیست: فیلتر انقضا و حجم، تیک ردیف‌ها، ستون بچ و بهای خرید، ورود و خروج فایل، چاپ بارکد | `pages/CatalogPage.tsx`، `pages/CatalogGallery.test.tsx` | موجود: `GET /products`، `GET /warehouses/expiring`. لازم: بهای خرید، ورود گروهی محصول، بارکد |
| ۴.۵ سفارش‌ها | 🟡 فهرست، جزئیات، سفارش تازه، لغو و خروجی CSV هست. نیست: تب وضعیت با تعداد، فیلتر بالای جدول، ستون پرداخت و فروشنده، انتخاب گروهی، چاپ فاکتور | `pages/OrdersPage.tsx`، `components/OrdersExport.tsx` | موجود: `GET /orders?status`، `GET /orders?customerId`، `GET /orders/export`. لازم: تعداد هر وضعیت، فیلتر تاریخ، فروشنده، راننده و پرداخت در `GET /orders`، تخصیص گروهی راننده |
| ۴.۶ مشتریان | 🟡 شاخص‌ها، تب‌ها، فیلتر، پنل کناری، پرونده و خروجی CSV هست. نیست: فیلتر و ستون مانده، ستون خرید و آخرین ویزیت، سقف اعتبار، ورود گروهی غیر از پزشکان | `pages/CustomersPage.tsx`، `components/CustomerQuickView.tsx`، `pages/CustomerFilePage.tsx`، `pages/CustomersPage.test.tsx` | موجود: `GET /customers`، `GET /customers/{customerId}/balance`، `POST /customers/import-doctors`. لازم: مانده، خرید و آخرین ویزیت در فهرست، سقف اعتبار |
| ۴.۷ انبار و موجودی | 🟡 موجودی هر انبار، رزرو، حد کم، حرکت‌ها، انقضا و انتقال هست. نیست: تب‌ها، ۵ شاخص، نوار حد سفارش، چاپ بارکد. چیدمان با کار ب است | `pages/OrdersPage.tsx` (`WarehousesPage`)، `components/WarehouseStock.tsx`، `components/StockMovements.tsx`، `components/ExpiringStock.tsx`، `pages/TransfersPage.tsx` | موجود: `GET /warehouses/stock`، `GET /warehouses/movements`، `GET /warehouses/expiring`، `POST /transfers`. لازم: ارزش موجودی، رسید ورود کالا، سفارش خرید |
| ۴.۸ خرید و تأمین‌کنندگان | ⏳ کار الف (`purchasing`) | در `components/nav.ts` نیست | لازم: همه |
| ۴.۹ نمای حسابداری | ⏳ کار الف (`accounting`). فقط «پرداخت‌ها» و «نقد و نسیهٔ روزانه» جدا هستند | `pages/PaymentsPage.tsx`، `components/DailyCash.tsx` | موجود: `GET /payments`، `GET /reports/daily-cash`، `GET /customers/{customerId}/statement`. لازم: جمع طلب‌ها، سن بدهی، پرداختنی، بانک، چک، سند، هزینه |
| ۴.۱۰ صورت‌های مالی | ⏳ کار الف (`statements`) | در `components/nav.ts` نیست | لازم: همه (دفتر کل) |
| ۴.۱۱ مرجوعی و برگ بستانکاری | 🟡 مرجوعی مشتری، مقصد کالا، تأیید ردیف به ردیف و کالای خراب هست. نیست: تب‌ها، مرجوعی به تأمین‌کننده، چاپ برگ بستانکاری | `pages/ReturnsPage.tsx`، `pages/Returns.test.tsx` | موجود: `GET /returns`، `GET /returns/damaged`، `POST /returns/{returnId}/approve`. لازم: مرجوعی تأمین‌کننده |
| ۴.۱۲ نقشهٔ زنده | 🟡 نقشه، زوم روی نفر، جدول وضعیت و WhatsApp هست. نیست: نقشهٔ ماهواره‌ای، فیلتر نقش، جستجو، حالت بی‌حرکت، کارت‌های پایین، تماس و تمام‌صفحه | `pages/LiveMapPage.tsx`، `components/LiveMapView.tsx`، `pages/LiveMap.test.tsx` | موجود: `GET /live-map`، `GET /customers/map`. لازم: نقش و حالت بی‌حرکت در پاسخ، منبع تصویر ماهواره‌ای |
| ۴.۱۳ مسیر گذشته | 🟡 تقویم، پخش، توقف‌ها و ورود و خروج هست. نیست: سرعت ۱×، ۲× و ۴×، خروجی GPX/PDF، مقایسهٔ روزها. نگهداری ۹۰ روز است، راهنما ۳۰ روز | `pages/RouteHistoryPage.tsx`، `components/RouteMapView.tsx`، `pages/RouteHistory.test.tsx` | موجود: `GET /tracking/history`، `GET /tracking/days` |
| ۴.۱۴ مکان‌ها | 🟡 سطح‌ها با مسیر بالای جدول، افزودن، ادغام، ورود و خروج فایل هست. نیست: نقشهٔ کنار درخت، مرز محله‌ها، تعداد مشتری هر مکان. چیدمان با کار ب است | `pages/PlacesPage.tsx`، `components/ProvincesPanel.tsx`، `pages/RegionsPage.tsx` | موجود: `GET /places`، `POST /places/import`، `GET /customers/map`. لازم: مرز مکان، تعداد مشتری |
| ۴.۱۵ عملکرد فروشندگان | 🟡 جدول شاخص‌ها، امتیاز تیم، اهداف و مقایسهٔ ماه‌ها در دو صفحه پخش است. نیست: نمودار مقایسه، قیف ویزیت به سفارش، رتبه، کمیسیون | `pages/ReportsPage.tsx`، `components/TeamScoreboard.tsx`، `components/KpiCompareView.tsx`، `pages/TargetsPage.tsx` | موجود: `GET /reports/kpis`، `GET /reports/kpi-compare`، `GET /targets`. لازم: کمیسیون |
| ۴.۱۶ گزارش فروش | 🟡 فروش بر اساس انبار، شهر و استان، و خروجی CSV هست. نیست: نمودار روند، انتخاب محصول، خریداران برتر، جدول فاکتورها. چیدمان با کار ج است | `pages/ReportsPage.tsx`، `components/SalesByPlace.tsx`، `pages/ReportsMoney.test.tsx` | موجود: `GET /reports/sales`، `GET /orders/export`. لازم: فروش روزانهٔ هر محصول (اکنون فقط از خروجی سفارش‌ها) |
| ۴.۱۷ کاربران و نقش‌ها | 🟡 کاربران، نقش‌ها و همهٔ دسترسی‌ها هست. نیست: تب نقش با تعداد، جستجو، آنلاین بودن، خروجی، جدول ماتریسی. چیدمان نقش‌ها با کار ب است | `pages/UsersPage.tsx`، `components/RolesPanel.tsx`، `components/RolesPanel.test.tsx`، `pages/AuditPage.tsx` | موجود: `GET /users`، `GET /roles`، `GET /permissions`، `GET /audit-logs` |
| ۴.۱۸ تنظیمات سیستم | ⏳ کار الف (`systemSettings`) | در `components/nav.ts` نیست | موجود: `GET /settings/shift-alerts`، `/company-config/{code}` (فقط خواندن، در openapi نیست). لازم: مشخصات شرکت، نرخ ارز، سال مالی، مالیات |
| ۴.۱۹ پنجرهٔ فرمان Ctrl+K | 🟡 صفحه‌ها با صفحه‌کلید پیدا می‌شوند. نیست: رکوردها، کارهای سریع، تب‌های فیلتر (کار د) | `components/PageSearch.tsx`، `components/Shell.test.tsx` | موجود: `GET /customers?q`، `GET /products?q`. لازم: جستجوی سفارش |
| ۴.۲۰ مرکز اعلان‌ها | 🟡 فهرست، خوانده شد و همه خوانده شد هست. نیست: تب‌های دسته، دکمهٔ کار داخل هر اعلان، تنظیمات اعلان | `pages/NotificationsPage.tsx`، `components/TelegramCard.tsx` | موجود: `GET /notifications`، `POST /notifications/read-all`. لازم: تنظیمات اعلان هر کاربر |
| ۴.۲۱ فرم‌های ثبت و ویرایش | 🟡 سفارش، محصول، مشتری و پرداخت هست. نیست: سند حسابداری، سفارش خرید و رسید، هشدار سقف اعتبار، پیش‌نویس سفارش | `pages/OrdersPage.tsx` (`NewOrderForm`)، `pages/CatalogPage.tsx`، `components/NewCustomerForm.tsx`، `pages/PaymentsPage.tsx`، `components/Modal.tsx` (`FormModal`) | موجود: `POST /orders`، `POST /products`، `POST /customers`، `POST /payments`. لازم: سند، خرید، سقف اعتبار، پیش‌نویس |
| ۴.۲۲ صفحهٔ جزئیات سفارش | 🟡 جزئیات در پنجرهٔ شناور است: قلم‌ها، پرداخت و تاریخچهٔ متنی. نیست: نوار مراحل (کار د)، چاپ، کارت سندهای مرتبط، نقشه | `pages/OrdersPage.tsx` (`OrderDetails`)، `components/FinalizeOrder.tsx` | موجود: `GET /orders/{orderId}` (با `history`)، `POST /payments`، `POST /returns` |
| ۴.۲۳ تأییدها و گزارش رویدادها | ⏳ صفحهٔ صف تأیید ساخته نشده (کار الف، `approvals`). تأیید یک‌مرحله‌ای در داشبورد و گزارش رویدادها جدا هستند | `components/ApprovalQueue.tsx`، `pages/AuditPage.tsx`، `pages/Audit.test.tsx` | موجود: `GET /customer-approvals`، `GET /returns?status`، `GET /payments?status`، `GET /audit-logs`. لازم: تأیید دومرحله‌ای، سقف‌ها، IP در رویدادها |
| ۴.۲۴ خطاها و حالت‌های سیستم | 🟡 پیام خطا، پیام خالی و پیام «دسترسی ندارید» متنی هستند. نیست: نمای ذخیره‌شده، نوار انتخاب گروهی، پنجرهٔ تأیید با دلیل، صفحهٔ ۴۰۳، اسکلت، نوار قطع اتصال (کار د) | `api/admin.ts` (`errorMessage`)، `components/useLoad.ts` | — |
| ۴.۲۵ میز کار میدانی | ⏳ در پنل وب نیست (کار الف، `mobileField`). بیشتر این کارها در اپ موبایل هستند | `src/LifeDrop.Mobile/DailyPlanPage.xaml.cs`، `src/LifeDrop.Mobile/DeliveryPage.cs`، `src/LifeDrop.Mobile/WarehouseOrdersPage.cs` | موجود: `GET /visit-plan`، `GET /deliveries`، `GET /warehouse/orders`، `GET /customer-approvals`. لازم: امضای تحویل |
| ۴.۲۶ قالب سندها | ⏳ کار الف (`documents`) | در `components/nav.ts` نیست | موجود: `GET /orders/{orderId}`، `GET /payments/{paymentId}`، `GET /customers/{customerId}/statement`، `GET /returns/{returnId}`. لازم: ذخیرهٔ قالب، شماره‌گذاری، ارسال |
| ۴.۲۷ گزارش‌های پیشرفته | ⏳ کار الف (`advancedReports`) | در `components/nav.ts` نیست | موجود: `GET /reports/sales`، `GET /warehouses/expiring`، `GET /reports/kpis`. لازم: سن بدهی، ارزش انبار، سود |
| ۴.۲۸ یکپارچه‌سازی‌ها | ⏳ کار الف (`integrations`). وضعیت WhatsApp API در صفحهٔ بازاریابی هست | `pages/MarketingPage.tsx` | موجود: `GET /marketing/status`. لازم: SMS، درگاه و بانک، کلید API، webhook |
| ۴.۲۹ هوش تجاری | ⏳ کار الف (`bi`). مقایسهٔ ماه‌ها و گزارش‌های ذخیره‌شده در صفحهٔ گزارش‌ها هستند | `components/KpiCompareView.tsx`، `components/SavedReports.tsx` | موجود: `GET /reports/kpi-compare`، `GET /saved-reports`. لازم: حاشیهٔ سود، DSO |
| ۴.۳۰ بازبینی کل سیستم | ⏳ صفحه ندارد و در کارهای الف تا د هم نیامده است | در `components/nav.ts` نیست | — (در راهنما جدول وضعیت خود دیزاین است، نه دادهٔ شرکت) |

## بخش ۵: اجزای مشترک

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| Badge | 🟡 پنج رنگ و نقطه هست. آیکون خطا در نشان قرمز نیست | `components/Badge.tsx` | — |
| Button | ✅ اصلی، ساده، آیکونی، با آیکون و غیرفعال | `index.css` (`.tool-button`، `.icon-button`، `button:disabled`)، `components/PageHead.tsx` (`AddButton`) | — |
| Card | ✅ ساده و قابل کلیک | `index.css` (`.panel`، `.tile`، `button.kpi-card`) | — |
| Input Field | 🟡 نام بالای فیلد هست. حالت خطا روی خود فیلد (`aria-invalid`) در هیچ فایلی نیست | `components/Field.tsx`، `components/Field.test.tsx` | — |
| Table | 🟡 ظاهر یکسان هست. تیک ردیف فقط در مشتریان است و «انتخاب همه» ندارد | `index.css` (`.table-scroll`)، `components/sort.tsx`، `pages/CustomersPage.tsx` | — |
| AppHeader | 🟡 Quick Create و Synced ندارد (کار د) | `components/Shell.tsx` | — |
| KpiCard | ✅ نام، عدد، تغییر و آیکون | `pages/DashboardPage.tsx` (`KpiCard`)، `index.css` (`.kpi-card`) | — |
| StatusStepper | ⏳ کار د | مراحل سفارش فقط متن است: `pages/OrdersPage.tsx` (`web.orders.history`) | موجود: `history` در `GET /orders/{orderId}` |
| ConfirmDialog با دلیل اجباری | ⏳ کار د. `window.prompt` و `window.confirm` هنوز استفاده می‌شوند | `pages/OrdersPage.tsx` (`cancelPrompt`)، `pages/PaymentsPage.tsx` (`reasonPrompt`) | موجود: دلیل را همین API‌ها می‌گیرند |
| CommandPaletteModal | 🟡 فقط صفحه‌ها (کار د) | `components/PageSearch.tsx` | مثل ردیف ۴.۱۹ |
| DocumentPreviewSheet | ⏳ کار الف (`documents`) | در کد نیست | مثل ردیف ۴.۲۶ |

## بخش ۶: رفتارها

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| ثبت، ویرایش و لغو رکوردها | 🟡 سفارش، محصول، مشتری، پرداخت، مرجوعی و کاربر هست. تأمین‌کننده، خرید و سند نیست. دلیل لغو با `window.prompt` گرفته می‌شود | `components/Modal.tsx` (`FormModal`)، `components/CustomerDetailsEditor.tsx` | لازم: تأمین‌کننده، خرید، سند |
| جستجو و فیلتر | 🟡 مشتری، محصول و گزارش‌ها فیلتر دارند. فهرست سفارش‌ها ندارد و جستجوی سراسری فقط صفحه‌هاست | `components/CustomerFilterBar.tsx`، `pages/CatalogPage.tsx`، `pages/ReportsPage.tsx` | لازم: فیلترهای بیشتر در `GET /orders` |
| کار گروهی روی ردیف‌ها | 🟡 فقط مشتریان: مالک و اولویت. سفارش ندارد (کار د) | `pages/CustomersPage.tsx` (`ticked`)، `components/CustomerOwnerBar.tsx`، `components/CustomerPriorityBar.tsx` | موجود: `PUT /customers/owner`، `PUT /customers/priority`. لازم: راننده و لغو گروهی سفارش |
| بررسی فرم | 🟡 خطا بالای فرم می‌آید و کد تکراری پیام روشن دارد. خطای کنار فیلد، هشدار تلفن تکراری و هشدار اعتبار نیست | `api/admin.ts` (`DUPLICATE_CODE`)، `pages/moneyInput.ts` | لازم: بررسی تلفن تکراری، سقف اعتبار |
| گردش تأیید بر اساس سقف | 🟡 تأیید یک‌مرحله‌ای با دسترسی هست. سقف مبلغ و مرحلهٔ دوم نیست | `components/ApprovalQueue.tsx`، `pages/DashboardPage.test.tsx` | لازم: سقف‌ها و زنجیرهٔ دو مرحله‌ای |
| میان‌برهای صفحه‌کلید | 🟡 `Ctrl+K` هست، `G` سپس `R` نیست | `components/Shell.tsx` (`KeyK`)، `components/Shell.test.tsx` | — |
| خروجی، ورود و چاپ | 🟡 خروجی CSV، ورود مکان و پزشک، و چاپ گزارش ویزیت و سفارش مذخر هست. فایل `.xlsx`، ورود محصول و چاپ سند نیست | `components/csv.ts`، `components/OrdersExport.tsx`، `components/DoctorImport.tsx`، `components/VisitListReport.tsx` (`printVisits`)، `pages/WholesalerPage.tsx` | موجود: `GET /orders/export`، `POST /places/import`، `POST /customers/import-doctors`. لازم: ورود محصول |

## بخش ۱۰: سندهای چاپی

همه با صفحهٔ `documents` در کار الف ساخته می‌شوند.

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| فاکتور فروش | ⏳ | شماره و وضعیت پرداخت فقط روی صفحه: `pages/OrdersPage.tsx`، `components/FinalizeOrder.tsx` | موجود: `GET /orders/{orderId}` (`invoiceNumber`). لازم: مالیات و شمارهٔ مالیاتی |
| رسید تحویل | ⏳ | در کد نیست | موجود: `delivery` در `GET /orders/{orderId}`. لازم: امضا |
| سفارش خرید و رسید کالا | ⏳ | در کد نیست | لازم: همه |
| سند پرداخت و سند حسابداری | ⏳ | در کد نیست | موجود: `GET /payments/{paymentId}`. لازم: سند حسابداری |
| صورتحساب مشتری و تأمین‌کننده | ⏳ صورتحساب مشتری فقط روی صفحه است، چاپ ندارد | `components/CustomerStatement.tsx` | موجود: `GET /customers/{customerId}/statement`. لازم: تأمین‌کننده |
| برگ بستانکاری و بدهکاری | ⏳ | در کد نیست | موجود: `GET /returns/{returnId}`. لازم: برگ بدهکاری |
| سربرگ و مشخصات شرکت | ⏳ | در کد نیست | لازم: نشانی، شمارهٔ مالیاتی، تلفن و ایمیل شرکت |
| کد QR | ⏳ QR فقط برای لینک دعوت شرکت هست | `components/inviteLinks.ts`، `pages/PlatformPage.tsx` | لازم: نشانی برای بررسی سند |
| بخش طرف حساب و مرجع | ⏳ | در کد نیست | موجود: `GET /customers/{id}` |
| جدول قلم‌ها با USD، IQD و دوگانه | ⏳ هر سفارش فقط یک ارز دارد | `api/admin.ts` (`currency` در `Order`) | لازم: نرخ ارز |
| جای امضا و مهر | ⏳ | در کد نیست | — |
| قواعد چاپ (`@media print`) | 🟡 برای گزارش ویزیت و سفارش مذخر هست. برای سند A4 نیست و رنگ سفید و تیره اجباری نشده | `index.css` (`@media print`)، `components/VisitListReport.tsx` | — |

## بخش ۱۱: اندازه‌های صفحه

از روی کلاس‌های کد. عرض‌های ۳۹۰، ۷۶۸، ۱۰۲۴ و ۱۲۸۰ برای این سند در مرورگر دیده نشدند.

| جزء | وضعیت | مدرک | API موجود یا لازم |
|---|---|---|---|
| دسکتاپ (از ۱۰۲۴px) | 🟡 نوار دو ردیفه و شبکهٔ ۱۲ ستونی داشبورد هست. تقسیم ۴۰/۶۰ مکان‌ها نیست | `components/Shell.tsx`، `pages/DashboardPage.tsx` (`lg:grid-cols-12`)، `pages/PlacesPage.tsx` | — |
| تبلت (۷۶۸ تا ۱۰۲۳px) | ✅ شاخص‌ها دو ستونی، جدول داخل قاب خودش می‌لغزد | `pages/DashboardPage.tsx` (`sm:grid-cols-2`)، `index.css` (`.table-scroll`) | — |
| موبایل: نوار و منوی دو ستونی | ✅ | `components/Shell.tsx` (`max-lg:grid-cols-2`) | — |
| موبایل: میز کار چهار نقش | ⏳ کار الف (`mobileField`). دکمه‌های ۴۰px برای انگشت در کل پنل هست | `index.css` (`pointer: coarse`) | مثل ردیف ۴.۲۵ |
| موبایل: کارت‌های افقی نقشهٔ زنده | ⏳ زیر نقشه جدول است | `pages/LiveMapPage.tsx` | موجود: `GET /live-map` |

## چیزهایی که در کارهای الف تا د نیامده‌اند

اگر لازم‌اند باید به پرامپت ۲ یا به یک کار جدا اضافه شوند:

1. آدرس جدا برای هر صفحه (۲.۴).
2. تب‌ها، فیلترها و ستون‌های فهرست سفارش‌ها (۴.۵).
3. کمبودهای محصولات (۴.۴)، مرجوعی (۴.۱۱)، نقشهٔ زنده (۴.۱۲)، مسیر گذشته (۴.۱۳)، مرکز اعلان‌ها (۴.۲۰).
4. صفحهٔ بازبینی کل سیستم (۴.۳۰).
5. جستجوی سفارش در Ctrl+K: کار د می‌گوید «با API موجود»، ولی `GET /orders` جستجو با شماره ندارد.
6. تفاوت قلم‌ها، گردی گوشه‌ها، فاصله‌ها و رنگ «اطلاع» با راهنما (بخش ۳).
