# DECISIONS.md — تصمیم‌های پایه‌ی اپ «حساب»

> بخش اول برای دانیل (غیرفنی). بخش دوم قرارداد فنی برای سه thread موازی (A هسته، B رابط، C گزارش). هر تغییر در قرارداد = یک ورودی تاریخ‌دار در انتهای همین فایل.

## خلاصه برای دانیل

| # | تصمیم | چرا |
|---|---|---|
| D1 | **همه چیز به تومان جمع زده می‌شود، و هر حساب ارز خودش را دارد** (تومان، دلار، یورو، درهم، تتر، طلای گرمی، سکه). نرخ‌ها را خودت با تاریخ وارد می‌کنی. | امروز تومانی، فردا دلاری؛ بدون مهاجرت داده. |
| D2 | **ملک، سهم شرکت و سرمایه‌گذاری هم «حساب» هستند** که هر وقت خواستی ارزش روزشان را ثبت می‌کنی. | خالص دارایی واقعی، نه فقط پول نقد. |
| D3 | **طلب و بدهی هم حساب‌اند** (با اسم شخص و سررسید). قرض دادن = انتقال از کارت به «طلب از فلانی». | خودکار در خالص دارایی و نقدینگی حساب می‌شوند. |
| D4 | **صفحه‌ی اول = دو عدد:** «نقد در دسترس الان» و «خالص دارایی» (تومان + دلار) + نمودار ۱۲ ماه + ورودی/خروجی‌های ۳۰ روز آینده. | خواسته‌ی تو: مدیریت نقدینگی، و مسیر بلندمدت ثروت. |
| D5 | **هر شرکت/ملک یک «منبع»** است؛ هر درآمد یا برداشت به منبعش وصل می‌شود. | گزارش «از هر شرکت چقدر برداشتم». |
| D6 | **استک ساده، بدون سرور:** HTML و جاوااسکریپت خالص، بدون فریم‌ورک و بدون مرحله‌ی build. داده فقط روی گوشی، رمزگذاری‌شده با کلیدی که از PIN ساخته می‌شود. | سریع، بی‌وابستگی، هر جایی قابل میزبانی. |
| D7 | **میزبانی نسخه‌ی ۱: Artifact در claude.ai** (انتخاب خودت). **نسخه‌ی ۲: GitHub Pages.** محدودیت‌های Artifact پایین‌تر نوشته شده؛ مهم‌ترینش: از ایران بدون فیلترشکن باز نمی‌شود و کاملاً آفلاین نیست. | امشب سریع‌ترین راه؛ نسخه‌ی پایدار در v2. |

### هشدار صریح درباره‌ی میزبانی روی claude.ai (D7)
۱. **claude.ai از ایران بدون فیلترشکن باز نمی‌شود** (Anthropic در ایران سرویس نمی‌دهد). یعنی اپ را فقط با VPN می‌توانی باز کنی.
۲. **آفلاین کامل نیست:** محیط Artifact اجازه‌ی Service Worker نمی‌دهد. بدون اینترنت (و VPN) صفحه باز نمی‌شود، هرچند داده‌ها روی گوشی امن می‌مانند.
۳. **دانلود فایل بکاپ مسدود است:** بکاپ رمزگذاری‌شده از راه جایگزین (کپی متن رمزشده یا قابلیت «ذخیره‌ی فایل» Artifact) گرفته می‌شود.
۴. داده‌ها در حافظه‌ی مرورگرِ همان آدرس Artifact ذخیره می‌شوند. **انتقال به GitHub Pages در v2 = بکاپ از نسخه‌ی ۱ و بازگردانی در نسخه‌ی ۲.** این مسیر از روز اول در کد پیش‌بینی شده.

نتیجه: نسخه‌ی ۱ برای امشب و تست مناسب است؛ برای استفاده‌ی روزمره در ایران، v2 باید روی GitHub Pages برود (github.com در بررسی میدانی ۱۵ آبان ۱۴۰۵ از اینترنت ایران بدون VPN باز بود؛ Vercel و Netlify ریسک تحریم حساب دارند، Cloudflare گاهی کند/فیلتر).

---

## قرارداد فنی (برای threadهای A، B، C)

### T1. استک
- Vanilla JS، ES modules (`<script type="module">`)، بدون build، بدون npm runtime dependency. تست با `node --test` (Node ≥ 20). هیچ CDN، هیچ Google Fonts. فونت: `assets/fonts/Vazirmatn-var.woff2` (variable، OFL) داخل پروژه.
- ارقام فارسی و جداکننده‌ی هزارگان فقط از `core/money.js` (`formatNumber`, `formatMoney`) و تاریخ فقط از `core/jalali.js`.
- هدف مرورگر: iOS Safari 16.4+ (standalone PWA)، Chrome اخیر.

### T2. چیدمان فایل‌ها و مالکیت (هیچ thread فایل thread دیگر را ویرایش نکند)
```
index.html                 B  (shell، لود فونت، <script type=module src=src/ui/app.js>)
manifest.webmanifest       B
sw.js                      B  (فقط اگر 'serviceWorker' in navigator و ثبت موفق؛ در Artifact نادیده گرفته می‌شود)
assets/fonts/*             stage0
assets/icons/*             B  (180/192/512 png)
src/core/contracts.js      stage0 (قفل؛ تغییر فقط با ورودی DECISIONS)
src/core/jalali.js         stage0 (آماده و تست‌شده)
src/core/money.js          stage0 (آماده)
src/core/ids.js            stage0 (آماده)
src/core/rates.js          A   rateAt
src/core/ledger.js         A   balances, netWorth, trend, liquidity, forecast
src/core/crypto.js         A   KDF + AES-GCM
src/core/db.js             A   IndexedDB encrypted persistence
src/core/store.js          A   facade: unlock, CRUD, subscribe, snapshot, settings
src/core/backup.js         A   encrypted export/import
src/core/recurring.js      A   generate due recurring tx
src/core/seed.js           A   default categories (no amounts)
src/ui/**                  B   app.js, router.js, screens/*.js, components/*.js, styles/*.css
src/report/monthly.js      C   pure report math
src/report/chart.js        C   SVG charts (bar, line) — B may import lineChart for home trend
src/report/csv.js          C   CSV export (UTF-8 BOM, Excel-friendly)
src/report/screen.js       C   exports reportScreen (see T6)
tests/core/*.test.js       A
tests/report/*.test.js     C
tests/fixtures/sample.js   stage0 (fake data, shared; A/C may add new fixture files, not edit this one)
```

### T3. مدل داده
تعریف دقیق در `src/core/contracts.js`. نکات کلیدی:
- **پول = عدد صحیح واحد خرد** هر ارز (`scale`): IRT 0، USD 2، GOLD18 3 (گرم با دقت میلی‌گرم)، COIN 0. هرگز float ذخیره نشود.
- **نرخ = تومان به‌ازای ۱ واحد اصلی ارز، دستی و تاریخ‌دار** (`rates`). IRT همیشه ۱. lookup: آخرین نرخ ≤ تاریخ؛ اگر نبود، اولین نرخ بعدی با پرچم `estimated`؛ اگر هیچ نرخی نبود، `missing` و آن حساب در جمع لحاظ نشود و UI هشدار دهد.
- **تاریخ ذخیره = ISO میلادی محلی** `YYYY-MM-DD`؛ ماه گزارش = کلید شمسی `'1405-09'` از `monthKeyOf`.
- **موجودی حساب = آخرین Valuation (≤ تاریخ) + اثر تراکنش‌های posted با تاریخ > تاریخ آن Valuation و ≤ تاریخ هدف.** ساخت حساب همیشه Valuation افتتاحیه می‌سازد. این یک قاعده هم موجودی اولیه، هم ارزش‌گذاری دوره‌ای ملک/سهم/طلا، هم تطبیق موجودی بانک را پوشش می‌دهد.
- **طلب/بدهی = حساب از نوع receivable/payable** با `personId` و `dueDate`. payable موجودی منفی دارد. بدون جدول جداگانه.
- **تراکنش planned** = جریان نقدی آینده؛ در موجودی اثر ندارد، فقط در پیش‌بینی. «تأیید» = تغییر status به posted (و date به امروز اگر کاربر خواست).
- **حذف**: تراکنش و Valuation و Rate حذف سخت؛ حساب/دسته/منبع/شخص فقط `archived: true`.
- **مهاجرت**: `meta.schemaVersion`. هر تغییر schema = تابع `migrate_N_to_N+1(snapshot)` در `core/migrations.js` (A) و قبل از اجرا بکاپ خودکار. بعد از ورود داده‌ی واقعی، تغییر schema نیاز به تأیید دانیل دارد.

### T4. امنیت و ذخیره‌سازی (A)
- IndexedDB نام `hesab`، version 1. storeها: `meta` (key/value، رمزنشده فقط: `salt`, `kdfIterations`, `wrappedKey`, `schemaVersion`)، `records` با keyPath `[kind, id]` و مقدار `{kind, id, iv, ct}`.
- کلید داده: AES-GCM 256 تصادفی (DEK). کلید PIN: PBKDF2-SHA-256، **310,000** تکرار، salt ۱۶ بایت → KEK. DEK با KEK wrap می‌شود (AES-KW یا AES-GCM). تغییر PIN = فقط re-wrap.
- هر رکورد: `JSON.stringify(entity)` → AES-GCM با iv تصادفی ۱۲ بایتی. settings هم رکورد `kind:'settings', id:'settings'`.
- بعد از unlock همه رکوردها رمزگشایی و در حافظه نگه داشته می‌شوند (داده کوچک است). نوشتن: write-through به IndexedDB.
- PIN: ۶ رقم. **محدودیت صادقانه**: PIN شش‌رقمی در برابر کسی که فایل IndexedDB را از گوشی باز کرده و brute-force آفلاین می‌کند مقاوم نیست؛ حفاظت اصلی همان قفل گوشی است. تأخیر پس از ۵ تلاش غلط (۳۰ ثانیه، دوبرابرشونده). قفل خودکار بعد از `autoLockMinutes` در پس‌زمینه.
- `navigator.storage.persist()` بعد از اولین unlock صدا زده شود.

### T5. بکاپ (A)
- فرمت فایل `.hesab` (JSON): `{format:'hesab-backup', v:1, schemaVersion, createdAt, kdf:{alg:'PBKDF2-SHA256', iterations, salt}, iv, ct}`؛ ct = AES-GCM کل snapshot با کلید ساخته‌شده از **PIN فعلی** + salt تازه.
- خروجی: اگر دانلود ممکن بود `<a download>`؛ در Artifact: (۱) قابلیت «give the viewer a file to save» اگر در runtime هست، وگرنه (۲) نمایش متن base64 با دکمه‌ی «کپی» (clipboard write با کلیک). `exportEncrypted()` فقط Blob/متن برمی‌گرداند؛ تصمیم نحوه‌ی تحویل با UI است (`ui/components/save-file.js`).
- بازگردانی: `<input type=file>` یا چسباندن متن. **قبل از جایگزینی، بکاپ خودکار داده‌ی فعلی ساخته و تحویل داده شود** (قاعده‌ی «حذف بدون بکاپ ممنوع»).
- `settings.lastBackupAt`؛ هشدار UI اگر > ۷ روز یا هرگز.
- CSV در `report/csv.js` (C): UTF-8 با BOM، ستون‌ها: تاریخ شمسی، تاریخ میلادی، نوع، مبلغ، ارز، مبلغ تومانی، حساب، حساب مقصد، دسته، منبع، شخص، یادداشت.

### T6. رابط‌ها بین ماژول‌ها
**core/store.js (A) — تنها راه UI و report به داده:**
```js
isInitialized(): Promise<boolean>
setupPin(pin: string): Promise<void>        // first run; also seeds default categories
unlock(pin: string): Promise<boolean>
lock(): void
changePin(oldPin, newPin): Promise<boolean>
list(kind, {includeArchived=false}={}): any[]     // sync, from memory
get(kind, id): any|undefined
put(kind, obj): Promise<any>     // validates, assigns id/createdAt/updatedAt, returns saved
remove(kind, id): Promise<void>  // hard delete for transactions/valuations/rates; archive otherwise
createAccount(account, openingAmountUnits, date): Promise<Account>  // creates opening Valuation too
snapshot(): Snapshot             // plain arrays of all kinds (incl. archived) + settings
getSettings(): Settings; setSettings(patch): Promise<Settings>
subscribe(fn: (change:{kind,id,op}) => void): () => void
wipeAll(): Promise<void>          // only callable after a successful backup in this session
```
**core/ledger.js (A) — توابع خالص روی Snapshot، همه مقادیر خروجی تومانی integer:**
```js
accountBalance(snap, accountId, date): Units                 // in account currency
accountValueToman(snap, accountId, date): {toman, rateStatus:'ok'|'estimated'|'missing'}
netWorth(snap, date): {toman, usd, assets, liabilities, liquid, byKind:{[kind]:toman}, missing:[currency]}
netWorthTrend(snap, endMonthKey, months=12): [{monthKey, date, toman, usd}]   // value at Jalali month end
liquidity(snap, date): {liquidToman, accounts:[{accountId, units, toman}]}
forecast(snap, fromDate, days=30): {start, end, items:[{date, kind:'planned'|'recurring'|'due', label, toman, sign}], projectedLiquid}
// due = receivable/payable with dueDate in window (sign + for receivable, − for payable)
```
**core/rates.js (A):** `rateAt(snap.rates, currency, date) → {rate, status, date}`.
**report/monthly.js (C) — خالص:**
```js
monthlyReport(snap, monthKey): {
  monthKey, incomeToman, expenseToman, net, savingsRate,   // savingsRate = net/income (null if income 0)
  bySource:[{sourceId, name, toman}], byCategory:[{categoryId, name, toman, share}],
  prev: {incomeToman, expenseToman, savingsRate}, delta: {income, expense}  // vs previous month
}
// Only status 'posted'. Transfers excluded. Foreign amounts -> toman at tx date (rateAt).
```
**report/chart.js (C):** `barChart(el, rows, opts)`, `lineChart(el, points, opts)` → SVG در el، با ResizeObserver، رنگ از CSS vars.
**report/screen.js (C):** `export const reportScreen = { id:'report', title:'گزارش', render(container, {store, navigate}) }` — B آن را در router ثبت می‌کند.
**UI router (B):** hash-based (`#/home`, `#/add`, `#/accounts`, `#/report`, `#/debts`, `#/settings`, `#/account/<id>`). هر screen: `{id, title, render(container, ctx)}` که تابع cleanup برمی‌گرداند.

### T7. صفحه‌ها (B) و ترتیب
تب‌بار پایین: **خانه** · **حساب‌ها** · **[+] ثبت** · **گزارش** · **طلب/بدهی**. تنظیمات از آیکون بالای خانه.
- خانه: نقد در دسترس (درشت)، خالص دارایی تومان + دلار، تغییر نسبت به ماه قبل، نمودار ۱۲ ماه، «۳۰ روز آینده» (planned/recurring/سررسیدها)، هشدار بکاپ، هشدار نرخ گم‌شده.
- ثبت سریع (≤۳ لمس): مبلغ با کیبورد عددی (`inputmode="decimal"`) فوکوس‌شده → دسته (پیش‌فرض آخرین) → ثبت. حساب پیش‌فرض = آخرین. تب نوع: خرج | درآمد | انتقال.
- حساب‌ها: گروه‌بندی بر اساس نوع، دکمه‌ی «ثبت ارزش امروز». نرخ‌ها در همین صفحه.
- طلب و بدهی: لیست بر اساس سررسید، تسویه = انتقال.
- طراحی: RTL، `env(safe-area-inset-*)`، حالت تاریک با `prefers-color-scheme`، دکمه‌ها ≥ ۴۴px، عرض‌های تست ۳۹۰ و ۴۳۰.

### T8. تست (A و C)
`npm test` (= `node --test "tests/**/*.test.js"`) باید سبز باشد. حداقل: تبدیل شمسی، money، rateAt (قبل/بعد/missing)، accountBalance با valuation وسط ماه، transfer چندارزی، netWorth با payable منفی، trend، forecast، monthlyReport با ارز خارجی، savingsRate با درآمد صفر، مهاجرت نسخه.

### T9. داده‌ی نمونه
فقط `tests/fixtures/sample.js` (اعداد ساختگی و گرد). هیچ عدد یا نام واقعی از پروفایل دانیل در کد، تست یا داده‌ی نمونه.

### T10. میزبانی
- v1: Artifact claude.ai از پوشه‌ی پروژه (index.html + فایل‌ها با `files`). manifest و sw در Artifact بی‌اثرند؛ کد باید بدون آن‌ها کار کند (feature-detect).
- v2: GitHub Pages روی ریپوی `danilehsanin/hesab` (Pages رایگان نیازمند ریپوی public است؛ کد هیچ داده‌ی شخصی ندارد) + sw.js برای آفلاین کامل. انتقال داده از راه بکاپ.
- پشتیبان در صورت فیلتر شدن github.io: میزبان ایرانی (لیارا/آروان، سرویس پولی → تأیید دانیل).

---
## لاگ تغییرات قرارداد
- 2026-12-04 — نسخه‌ی اول (stage 0).
- 2026-12-04 — A (هسته) تحویل شد؛ افزوده‌ها و دقیق‌سازی‌ها (سازگار با T6):
  - `netWorth().usd` و `netWorthTrend()[].usd` = **سنت دلار، عدد صحیح** (نمایش: `formatMoney(usd,'USD')`)؛ اگر نرخ دلار نباشد `null`. خروجی‌های اضافه: `usdStatus`، `estimated:[currency]`؛ trend فیلد `liquid` هم دارد.
  - `forecast()` → `{start, end, startLiquid, items, projectedLiquid}`؛ هر item: `{date, kind, label, toman(≥0), sign(±1), overdue, refId}`. planned معوق (قبل از امروز) با `overdue:true` می‌آید؛ planned/recurring که به حساب نقد نمی‌خورد حذف می‌شود.
  - ledger کمکی: `txEffects, txToman, toToman, isLiquid, isLiability, latestValuation, tomanToSecond`. rates: `latestRates`.
  - store: رویدادها `op:'put'|'remove'` و `{kind:'*', op:'unlock'|'lock'|'reload'}`. خطای اعتبارسنجی `ValidationError` با `field` و پیام فارسی. `pinStatus() → {fails, lockedUntil, waitMs}` برای شمارش معکوس. `isUnlocked()`، `runRecurring()` (خودکار هنگام unlock). PIN با ارقام فارسی هم قبول است.
  - settings خودکار پس از ثبت تراکنش جدید: `lastAccountId`، `lastCategoryId` (خرج)، `lastIncomeCategoryId`، `lastSourceId`.
  - بکاپ (T5، تغییر کوچک): بکاپ با **کلید داده** رمز می‌شود و کلید با PIN همان لحظه wrap شده (`wrappedKey` در فایل). یعنی خروجی گرفتن **PIN نمی‌خواهد**؛ بازگردانی PIN زمان بکاپ را می‌خواهد. روی دستگاه تازه (v2)، بازگردانی همان PIN را فعال می‌کند. API: `exportEncrypted(store) → {filename, json, text:'HESAB1:…', blob, counts}` (lastBackupAt را ثبت می‌کند)، `prepareRestore(store, File|Blob|text, pin) → {ok, error} | {ok, info, safetyBackup, commit()}` — UI باید اول `safetyBackup` (داده‌ی فعلی) را تحویل دهد، بعد `commit()`. `backupOverdue(settings)`، `daysSinceBackup(settings)`.
  - `wipeAll()` فقط پس از `exportEncrypted` در همان نشست.
- 2026-12-04 — B (رابط) تحویل شد:
  - ثبت سریع به‌جای `inputmode` از **صفحه‌کلید عددی داخل اپ** استفاده می‌کند (iOS کیبورد را با فوکوس برنامه‌ای باز نمی‌کند؛ این‌طوری بدون لمس اضافه آماده است). `inputmode="decimal"` در فرم‌های دیگر.
  - **Valuation افتتاحیه‌ی حساب جدید و طلب/بدهی جدید = دیروز** (`addDays(today,-1)`)، چون طبق T3 تراکنش‌های همان روز Valuation حساب نمی‌شوند؛ عدد واردشده یعنی «موجودی قبل از تراکنش‌های امروز».
  - طلب/بدهی جدید: انتخاب حساب نقد = حساب طلب/بدهی + انتقال؛ «بدون جابه‌جایی» = فقط Valuation افتتاحیه.
  - `?demo` در URL = store و ledger ساختگی داخل `src/ui/dev/` (هیچ ذخیره‌ای ندارد). اگر `core/store.js` در دسترس نباشد هم همین fallback اجرا می‌شود.
  - رمزگذاری به **secure context (https)** نیاز دارد؛ روی http صفحه‌ی قفل پیام خطا می‌دهد.
- 2026-12-04 — **بخش املاک (درخواست دانیل)، افزودنی؛ SCHEMA_VERSION تغییر نکرد** (kind تازه = مجموعه‌ی خالی، مهاجرت لازم نیست). مالک: A.
  - سه kind تازه در store (`RE_KINDS` در `core/realestate.js`، نه در contracts.js): `reProjects` (پروژه/فایل: نام، وضعیت، ارز، متراژ کل، شرکا `[{id,name,self?,shareBp}]` با جمع ۱۰۰٪، `accountId`)، `reUnits` (واحد: متراژ، وضعیت unsold/sold/kept، ارزش تخمینی، قیمت فروش، خریدار)، `reEntries` (ردیف: purchase/cost/sale/income/contribution/distribution، مبلغ، دسته‌ی هزینه، واحد، شریک، `txId`).
  - پیوند با خالص دارایی: هر پروژه یک حساب `property` دارد؛ `syncProjectValuation` ارزش آن را = **سهم من از ارزش پروژه** (Valuation روزانه با `reAuto:true`) نگه می‌دارد. آورده/برداشت **خودم** = انتقال بین حساب نقد من و حساب پروژه (نقدینگی درست می‌ماند).
  - فرمول‌ها: تمام‌شده = خرید + هزینه‌ها؛ سود محقق = فروش + درآمد − تمام‌شده؛ سود پیش‌بینی = سود محقق + مانده‌ی خریداران + ارزش واحدهای مانده؛ سهم هر شریک از سود = درصد × سود پیش‌بینی؛ ارزش سهم = آورده − برداشت + سهم سود (جمع = ارزش پروژه).
  - UI: `src/ui/realestate/screen.js` (مسیر `#/estate` و `#/estate/<id>`، ورودی از صفحه‌ی حساب‌ها).
- 2026-12-04 — **نرخ خودکار روزانه (درخواست دانیل: «هر روز خودت دلار و طلا رو چک کن»)، افزودنی؛ SCHEMA_VERSION تغییر نکرد.**
  - منبع: فایل عمومی و رایگان `iran-market/iran-market.github.io` → `data/popular.json` (بدون کلید، CORS باز، هر ۳۰ دقیقه از TGJU/نوبیتکس، واحد تومان). نمادها: USD_IRR_FREE، EUR_IRR_FREE، USDT_IRR، GOLD_18K_IRR (گرم ۱۸)، COIN_EMAMI_IRR. پشتیبان: همان فایل از jsDelivr.
  - Artifact اجازه‌ی fetch به دامنه‌ی دیگر نمی‌دهد؛ پس روی Artifact: یک کار زمان‌بندی‌شده‌ی روزانه (۱۷:۴۱ تهران) فایل عمومی را در دیتابیس Artifact (`feed/latest`، فقط خواندنی برای بیننده) کپی می‌کند و اپ موقع باز شدن آن را می‌خواند (`claude.use('db')`). در v2 (میزبانی مستقل) اپ مستقیم GET می‌کند. هیچ داده‌ای از کاربر بیرون نمی‌رود؛ فقط عدد عمومی وارد می‌شود.
  - `core/ratefeed.js`: `parseFeed`، `planRateWrites`، `syncRates(store,{sources,today,force})`. روزی یک بار هنگام unlock (`settings.ratesCheckedOn`). خاموش/روشن: `settings.autoRates` (پیش‌فرض روشن).
  - Rate فیلد اختیاری `source` گرفت: نبودن یا `'manual'` = دستی، `'auto:tgju'` = خودکار. **نرخ دستی همیشه مقدم است**: خودکار هیچ‌وقت روی نرخ دستی همان روز یا بعدش نمی‌نویسد. پرش بیش از ۳ برابر نسبت به آخرین نرخ رد می‌شود (محافظ ریال/تومان). نقل‌قول کهنه‌تر از ۱۰ روز یا stale نادیده.
  - **مهم برای هر republish:** `capabilities` را نفرستید (حذف = حفظ db). فرستادن `{}` دیتابیس نرخ را از اپ می‌گیرد.
- 2026-12-04 — **v2 برنامه‌ریزی، افزودنی؛ SCHEMA_VERSION تغییر نکرد.** سه kind تازه در store (`PLAN_KINDS` در `core/planning.js`): `budgets` {categoryId (فقط خرج، یکتا)، amount تومان، warnBp}، `goals` {name، type networth|savings|liquidity، currency IRT|USD، target، startDate، targetDate?، accountIds? برای savings}، `dues` {title، kind cheque|installment|bill|other، direction in|out، amount، currency، date، doneAt?، groupId/seq/of برای اقساط، txId?}. budgets و dues حذف سخت دارند. بودجه از `monthlyReport.byCategory` می‌خواند (زیردسته‌ها جمع می‌شوند). forecast() در ledger آیتم‌های dues را با `src:'dues'` می‌آورد (A). گزارش سالانه = سال شمسی، برای سال جاری تا امروز.
- 2026-12-05 — **v3 پرتفوی و جریان نقدی، افزودنی؛ SCHEMA_VERSION تغییر نکرد.** دو kind تازه (`PF_KINDS` در `core/portfolio.js`): `pfFlows` {accountId, type invest|divest|income، date، amount به واحد ارز حساب، txId?} فقط برای پولی که از حساب‌های من نگذشته یا سود دریافتی؛ `cfItems` {title، date، direction in|out، amount، currency، kind، probBp 1..10000، projectId?، doneAt?} پیش‌بینی دستی. هر دو حذف سخت. ورودی/خروجی پول دارایی = انتقال‌های posted بعد از اولین Valuation (خودکار) + pfFlows؛ ارزش اولیه (اولین Valuation>0) سرمایه‌ی شروع است مگر invest صریح با تاریخ قبل از آن باشد. IRR = XIRR، در بازه‌ی کمتر از ۳۰ روز null. دلاری = هر جریان با نرخ همان روز. تنظیمات جدید: `allocTargets` {class: bp}، `cashFloor` (تومان). جریان نقدی: `projectCashflow` = forecast ۱۲ ماه + cfItems؛ «مورد انتظار» وزن احتمال، «محتاطانه» فقط دریافتی قطعی و همه‌ی پرداختی‌ها. کف نقد = settings.cashFloor یا بزرگ‌ترین هدف liquidity.

- 2026-12-05 — **استقرار GitHub Pages، بدون تغییر مدل داده.** گردش‌کار `.github/workflows/pages.yml`: تست، ساخت با `scripts/build-site.mjs`، دیپلوی؛ روی هر push به main و هر روز ۱۷:۴۰ تهران. ساخت: لیست کامل فایل‌ها و هش نسخه را در `sw.js` می‌نویسد (آفلاین کامل از اولین باز شدن) و `src/ui/dev` را حذف می‌کند. نرخ: همان گردش‌کار خوراک عمومی را در زمان ساخت به `data/rates.json` (هم‌مبدأ) کپی می‌کند؛ `ratefeed.js` اول آن را می‌خواند، بعد raw.githubusercontent و jsdelivr. بدون commit ربات و بدون سرور. SW برای `data/` اول شبکه، بعد کش. Artifact هم کار می‌کند (منبع db). ریپو public است؛ فایل‌های پروفایل، `context/` و `SUMMARY.md` در ریپو نیستند.

- 2026-12-05 — **v4 املاک برای دلال، SCHEMA_VERSION 1→2.** دانیل سازنده نیست؛ خرید و فروش با پول خود (و شرکا) و واسطه‌گری می‌کند. همان kindها (`reProjects/reUnits/reEntries`) با فیلد `dealType: 'capital'|'brokerage'`. capital: وضعیت buying/holding/listed/sold؛ ملک تک‌واحدی با `estValue/salePrice/saleDate/buyer` روی خود فایل (واحدها اختیاری)؛ ردیف‌های وابسته با `forEntryId` (آورده‌ی من برای هزینه، برداشت شرکا از فروش) و حذف آبشاری. brokerage: `commissionTotal`، `dealValue`، `parties`، شرکا = دلال‌های همکار؛ وضعیت lead/contract/closed/cancelled؛ ردیف `commission` (با حساب → تراکنش درآمد با منبع «کمیسیون املاک»). مهاجرت `migrateDealsV2` (خالص، تکرارپذیر، بدون حذف): وضعیت‌های قدیمی land/building→holding، selling→listed، done→sold (`legacyStatus` می‌ماند)؛ بی‌شریک → شریک «خودم» ۱۰۰٪ (ارزش‌ها یکسان؛ تست شده). فرمول‌ها: سرمایه‌ی درگیر = آورده‌ی من − برداشت من؛ بازده سالانه = (1+roi)^(365/روز)−1 برای ≥۳۰ روز.
- 2026-12-05: «بالا بود» = کمیسیونی که به مشاور املاک موقع خرید/فروش داده می‌شود (نه بالاسری). دسته‌های buyCommission/sellCommission در هزینه‌ی فایل؛ جزو تمام‌شده و سود؛ `commissionPaid` در خلاصه. چند ملک = چند فایل (دکمه‌ی «ملک یا فایل جدید» بالای فهرست) یا چند واحد در یک فایل.
- 2026-12-05: تب «حساب‌ها» فقط نقد و بانک؛ تب «دارایی‌ها» (قبلاً پرتفوی) ملک، طلا، ارز، سهام، صندوق، رمزارز، سرمایه‌گذاری + فایل‌های املاک.
- 2026-12-05 — **v4.3 دفتر شرکا، بدون تغییر SCHEMA.** شرکای دفتر فقط نام‌ها در `settings.officePartners` ([{id,name,self?}]؛ «خودم» همیشه `pt_self`)؛ هر فایل می‌تواند شریک‌های دلخواه یا بدون «خودم» داشته باشد (سهم شخصی ۰ → در خالص دارایی شخصی نمی‌آید). `core/office.js`: `officeLedger` (به‌ازای ارز و شریک: پرداخت، سهم از هزینه، اختلاف، برداشت، سود محقق، سهم کمیسیون) و `settle` (پیشنهاد تسویه). هر هزینه‌ی خرید/هزینه: «چه کسی پرداخت کرد؟» (شریک یا صندوق فایل)؛ آورده‌ی وابسته با `forEntryId`؛ اگر پرداخت‌کننده «خودم» و حساب انتخاب شده، انتقال از حساب بانکی/نقد. ساخت فایل فقط نام + ارزش. وضعیت‌ها فقط فعال/فروخته (دلالی: فعال/تسویه‌شده)؛ وضعیت‌های قدیمی (listed, buying, lead, cancelled) هنوز بارگذاری می‌شوند. حذف دارایی/فایل = بایگانی نرم + «بازگردانی» فوری + تنظیمات › حذف‌شده‌ها (`core/restore.js`).
- 2026-12-05 — **v4.4 پول فروش/کمیسیون به حساب کدام شریک رفت + بدهی بین شرکا، بدون تغییر SCHEMA.** فروش و کمیسیون «دریافت‌کننده» دارند: همه‌ی مبلغ به‌صورت یک `distribution` برای آن شریک (اگر خودم و حساب انتخاب شد، انتقال به حساب من)، یا «تقسیم بین همه طبق سهم»، یا صندوق فایل. موقعیت شریک در فایل = آورده − دریافتی + سهم از سود محقق (`positionOf`)؛ جمع = نقد صندوق. بدهی‌ها داخل هر فایل با `settle` و جمع جفتی («من به X بدهکارم / X به من»). تسویه = آورده‌ی پرداخت‌کننده + برداشت دریافت‌کننده (جفت‌شده با `forEntryId`)، با انتقال از/به حساب من در فایل‌های دارای حساب.
