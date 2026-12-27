# ERP: جداول حسابداری و انبارداری (مرحله ۵.۱۲۸)

وضعیت: **`stock_movements` و `stock_batches` از ۵.۱۳۲ با تابع `stock_move` (مایگریشن ۰۰۹۸) نوشته و خوانده می‌شوند؛ `customer_ledger` از ۵.۱۲۹ (فاکتور) و ۵.۱۳۰–۵.۱۳۱ (پرداخت و انتقال قبلی).** جزئیات در `docs/STOCK.md`.
مایگریشن: `db/migrations/0096_accounting_warehouse_ledgers.sql`. جدول‌های قبلی تغییر نکرده‌اند.

## جدول‌های موجود که به هم وصل‌اند

| جدول | نقش | کلید ارتباط |
|---|---|---|
| `warehouses` | انبار (هر شهر یک انبار) | `(tenant_id, id)` |
| `products` | کالا | `(tenant_id, id)` |
| `customers` | مشتری | `(tenant_id, id)` |
| `orders` + `order_items` | فاکتور و سطرها (دسته و انقضا هر سطر در ۰۰۹۴) | `warehouse_id`, `customer_id` |
| `warehouse_stock` | موجودی شمارش‌شدهٔ هر انبار و کالا (فقط مقدار فعلی) | `(warehouse_id, product_id)` |
| `payments` | پرداخت مشتری (`direction` in/out، `order_id` دستی) | `customer_id`, `order_id` |
| `returns`, `return_items` | مرجوعی مشتری | `order_id` |
| `warehouse_damaged_stock`, `warehouse_writeoffs` | ضایعات و منقضی کنار گذاشته‌شده | `warehouse_id` |
| `stock_transfers` + `stock_transfer_items` | انتقال بین انبارها | دو انبار |

## جدول‌های تازه (۰۰۹۶)

### `stock_movements` — تاریخچهٔ انبار
هر تغییر موجودی یک کالا در یک انبار یک ردیف است، با **مانده بعد از آن** (`balance_after`).
- `kind`: `count` (شمارش)، `receive` (ورود)، `issue` (خروج برای فاکتور)، `transfer_out`/`transfer_in`، `return_in` (مرجوعی)، `damage`، `writeoff`، `adjust`، `bonus_out` (بونص)، `delivery_back` (برگشت از تحویل).
- `quantity` ≠ ۰ (مثبت = ورود، منفی = خروج)؛ `balance_after` ≥ ۰.
- `batch_number`، `expiry_date` دسته‌ای که جابه‌جا شد؛ `ref_type`/`ref_id` سند مبدأ (فاکتور، انتقال، مرجوعی…)؛ `actor_id` کاربر.
- اجازهٔ DB: فقط SELECT و INSERT (تاریخچه تغییر نمی‌کند).
- چرا: `warehouse_stock` فقط مقدار فعلی دارد؛ برای گزارش «چه شد» و کنترل کسری لازم است.

### `stock_batches` — دسته‌ها و انقضا
مقدار فعلی هر دسته (`batch_number` + `expiry_date`) یک کالا در یک انبار.
- یکتا: `(tenant_id, warehouse_id, product_id, batch_number, expiry_date)`.
- `quantity` ≥ ۰.
- کاربرد: خروج به ترتیب انقضا (FEFO)، هشدار نزدیک انقضا، کنترل فاکتور با دسته.
- اجازهٔ DB: SELECT، INSERT، UPDATE.

### `customer_ledger` — حساب مشتری
دفتر حساب هر مشتری **در هر ارز** (IQD / USD). ردیف‌ها فقط اضافه می‌شوند.
- `entry_kind`:
  - `invoice`: فاکتور (بدهکار، مثبت).
  - `payment`: پرداخت (بستانکار، منفی).
  - `return_credit`: مرجوعی (بستانکار).
  - `refund`: بازپرداخت نقدی به مشتری.
  - `adjustment`: اصلاح دستی (با یادداشت).
- `amount` ≠ ۰. `order_id` و `payment_id` سند مبدأ.
- مانده = جمع `amount` (مثبت یعنی مشتری بدهکار است).
- اجازهٔ DB: SELECT، INSERT.
- چرا: صورتحساب مشتری و گزارش بدهکاری از این یک جدول خوانده می‌شود، نه از جمع‌زدن فاکتور و پرداخت هر بار.

## قاعده‌های یکپارچگی (در دیتابیس)
- هر سه جدول تازه RLS دارند (`tenant_isolation_policy`) و ستون `tenant_id` دارند.
- کلیدهای خارجی به `warehouses`، `products`، `customers` با `tenant_id` ترکیبی: یک ردیف نمی‌تواند به شرکت دیگر اشاره کند.
- مقدار منفی موجودی و دسته، و مبلغ صفر در دفتر، توسط CHECK رد می‌شوند.

## کارهای بعدی که این جدول‌ها لازم دارند
1. ✅ ۵.۱۳۲: هر تغییر موجودی شمارش‌شده (فاکتور، تحویل، انتقال، مرجوعی، ضایعات، شمارش) یک ردیف `stock_movements` می‌نویسد و `warehouse_stock` و دسته‌ها را هم‌زمان به‌روز می‌کند.
2. تثبیت فاکتور و مرجوعی و پرداخت، ردیف‌های `customer_ledger` بنویسند. پرداخت‌های قدیمی و فاکتورهای ثبت‌شده در ۰۰۹۶ به‌صورت خودکار پر نمی‌شوند؛ اولین بار با یک کار جداگانه و با تأیید مالک.
3. ✅ ۵.۱۳۲: خروج از `stock_batches` به ترتیب انقضا (FEFO).
4. گزارش‌ها: صورتحساب مشتری، گردش انبار، کالاهای نزدیک انقضا، روزانهٔ نقد/قرض.

## باز و منتظر مالک
- آیا هر پرداخت قدیمی و هر فاکتور قبل از ۰۰۹۶ باید به دفتر مشتری بیاید؟ (فعلاً نه.)
- ارز دفتر: آیا تبدیل IQD/USD لازم است یا هر ارز جدا حساب شود؟ (فعلاً جدا.)
