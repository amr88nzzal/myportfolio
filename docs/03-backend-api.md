# 3️⃣ الخادم والـ API (Backend)

الخادم في `server.ts` مع منطق نقي قابل للاختبار في `backend/utils.ts` و`backend/contactGuard.ts`. يعمل بـ Express 4 ويُشغَّل بـ `tsx`.

---

## 1. ترتيب التهيئة في `server.ts`

1. تحميل `.env` عبر `dotenv`.
2. `app.disable('x-powered-by')` و`app.set('trust proxy', 1)` (الخادم خلف وسيط واحد).
3. **ترويسات أمان** على كل الردود: `X-Content-Type-Options: nosniff`، `X-Frame-Options: SAMEORIGIN`، `Referrer-Policy`، `Permissions-Policy`؛ وفي الإنتاج أيضاً `Content-Security-Policy-Report-Only` (يسجّل ولا يحجب).
4. **قارئات JSON** بحدود مختلفة (تُسجَّل الأخص أولاً):
   | المسار | الحد |
   | :--- | :--- |
   | `/api/contact` | 16 KB |
   | `/api/upload-image` | 8 MB |
   | أي مسار آخر | 1 MB |
5. أدوات الأمان: `rateLimit` و`signAdminToken` و`isValidAdminToken` و`requireAdmin` و`safeEqual` و`escapeHtml`، وحماية التواصل في `backend/contactGuard.ts`.
6. مسارات الـ API، ثم الملفات الثابتة (مع ترويسات الكاش)، ثم Vite (تطوير) أو `dist/` (إنتاج).

---

## 2. المتغيرات البيئية (`.env`)

| المتغير | مطلوب؟ | الافتراضي | الاستخدام |
| :--- | :-: | :--- | :--- |
| `PORT` | لا | `3300` | منفذ الخادم |
| `NODE_ENV` | لا | — | `production` يقدّم `dist/`، غير ذلك يشغّل Vite |
| `ADMIN_PASSWORD` | **نعم** للدخول بكلمة مرور | **لا يوجد** | كلمة مرور الإدارة. إن تُركت فارغة يعمل الدخول بالرمز المؤقت فقط |
| `SESSION_SECRET` | موصى به | `ADMIN_PASSWORD` ثم قيمة عشوائية عند كل إقلاع | مفتاح توقيع جلسات الإدارة |
| `TELEGRAM_BOT_TOKEN` | لتيليغرام | — | توكن البوت (يقبل أيضاً رابط API كاملاً فينظّفه `sanitizeTelegramToken`) |
| `TELEGRAM_CHAT_ID` | لتيليغرام | — | معرّف المحادثة |
| `SMTP_HOST` | لا | `smtp.gmail.com` | خادم البريد |
| `SMTP_PORT` | لا | `587` | المنفذ (`465` = اتصال مشفّر مباشر `secure`) |
| `SMTP_USER` | للبريد | — | حساب البريد |
| `SMTP_PASS` (أو `EMAIL_APP_PASSWORD`) | للبريد | — | كلمة مرور التطبيق |
| `EMAIL_FROM` | لا | `SMTP_USER` | عنوان المرسل |
| `EMAIL_ALERT_ADDRESS` | لا | `SMTP_USER` | وجهة التنبيهات (يمكن تجاوزها من لوحة الإدارة) |
| `GITHUB_TOKEN` | لا | — | توكن GitHub للقراءة فقط (بلا صلاحيات) يرفع حد الخادم إلى 5000 طلب/ساعة |
| `TRUST_CLOUDFLARE_HEADERS` | لا | `false` | `true` = استخدام `CF-Connecting-IP` كعنوان الزائر لتحديد المعدل. **فعّله فقط** إن كان الموقع لا يُوصَل إلا عبر Cloudflare (المنفذ 3300 مغلق عن الإنترنت) وإلا يمكن تزوير الترويسة |
| `DISABLE_HMR` | لا | — | في `vite.config.ts`: `true` يعطّل HMR (خاص بمنصة AI Studio) |


---

## 3. المصادقة (Authentication)

```mermaid
flowchart TD
    A[المدير يكتب كلمة مرور أو رمزاً] --> B{POST /api/verify-admin}
    B -->|يطابق ADMIN_PASSWORD| C[✅ توكن موقّع]
    B -->|يطابق OTP صالح| C
    B -->|غير ذلك| D[❌ 401]
    E[POST /api/request-otp] --> F[يُرسل OTP إلى Telegram و/أو البريد]
    F --> B
    C --> G[يُرسل في كل طلب إداري:<br/>Authorization: Bearer token]
```

- **التوكن:** `"<انتهاء-بالميلي-ثانية>.<HMAC-SHA256>"`، صلاحيته **ساعتان**، يُتحقق منه بـ `timingSafeEqual`.
- **الرمز المؤقت (OTP):** 6 أرقام عبر `crypto.randomInt`، صالح **10 دقائق**، **استخدام واحد**، يُلغى بعد **5 محاولات خاطئة** من أي IP، محفوظ في ذاكرة العملية (يضيع عند إعادة التشغيل)، ولا يُكتب في السجل.
- **المقارنات** كلها بزمن ثابت (`safeEqual`).

---

## 4. تحديد معدل الطلبات (Rate limiting)

حدود المسارات العامة في الذاكرة لكل `IP` ولكل مسار، عند التجاوز: `429` مع `Retry-After`. حماية نموذج التواصل لها طبقة إضافية مستمرة في `data/contact-guard.json` (بصمات HMAC فقط، بلا IP أو بريد صريح) حتى لا تتصفر حدود الرسائل عند إعادة التشغيل.

| المسار | الحد |
| :--- | :--- |
| `POST /api/verify-admin` | 10 طلبات / 15 دقيقة |
| `POST /api/request-otp` | 3 طلبات / 15 دقيقة |
| `GET /api/contact-token` | 30 طلباً / ساعة |
| `POST /api/contact` | حد عام 10 طلبات / ساعة في الذاكرة، ثم حد مستمر: 3 رسائل مقبولة/محجورة / ساعة لكل IP و2 / يوم لكل بريد |
| `POST /api/visit` | 1 طلب / ساعة |
| `GET /api/github` | 60 طلباً / ساعة |

> ⚠️ **خلف Cloudflare أو وسيط:** `IP` مأخوذ من `X-Forwarded-For` (قفزة واحدة موثوقة)، أو من `CF-Connecting-IP` إن فعّلت `TRUST_CLOUDFLARE_HEADERS`. إن ظهر في السجلات أن كل الزوار بنفس العنوان فسيتشارك الجميع نفس الحد؛ فعّل الخيار المناسب لبنيتك.

---

## 5. جدول المسارات

الاختصارات: 🌐 عام · 🔐 يحتاج توكن إدارة.

### 5.1 الملف الشخصي (المحتوى)

| الطريقة والمسار | الوصول | الوصف |
| :--- | :-: | :--- |
| `GET /api/portfolio` | 🌐 | يعيد المحتوى المحفوظ (`portfolio-store.json`) أو `null`. غير المدير يحصل على `telegramBotToken` و`telegramChatId` فارغين |
| `POST /api/portfolio` | 🔐 | يحفظ المحتوى. يتحقق من: `name` نص غير فارغ، `portraitImage` نص غير فارغ، و`experiences/projects/education/skills` مصفوفات (وإلا `400`). **يفرّغ دائماً** `telegramBotToken` و`telegramChatId`. بعد الحفظ **يحذف الصور المرفوعة** (`user_upload_*`) التي كانت مستخدمة وصارت غير مستخدمة |
| `POST /api/reset-portfolio` | 🔐 | يعيد المحتوى الافتراضي ويُبقي إعدادات التنبيهات فقط في `portfolio-store.json`. لا يمس الرسائل |

### 5.2 الرسائل والتواصل

| الطريقة والمسار | الوصول | الوصف |
| :--- | :-: | :--- |
| `GET /api/contact-token` | 🌐 (محدود) | يصدر توكن نموذج موقّعاً بـ HMAC ولمرة واحدة، صالحاً ساعتين، ولا يُقبل قبل مرور **4 ثوانٍ** على إصداره. الرد: `{success, formToken, minAgeMs, expiresInMs}` مع `Cache-Control: no-store` |
| `POST /api/contact` | 🌐 (محدود) | **جسم JSON فقط (16KB كحد أقصى):** `name`, `email`, `subject?`, `message`, `website` (honeypot), `formToken`, وعند التحدي `challengeToken` و`challengeAnswer`. أي حقل آخر أو نوع غير نصي يُرفض. **الحدود:** الاسم 100، البريد 150، الموضوع 150 (الافتراضي «Direct Inquiry»)، الرسالة 4000 حرف؛ التجاوز أو بريد غير صالح = `400`. التوكن المزوّر/المنتهي/المعاد استخدامه = `400 form_token_invalid`، والإرسال قبل 4 ثوانٍ = `429 form_too_fast` دون استهلاك التوكن. الحدود المستمرة 3/ساعة لكل IP و2/يوم لكل بريد = `429 contact_rate_limited`. التكرار خلال 7 أيام يرد نجاحاً شكلياً دون حفظ/تنبيه جديد. نقاط الاشتباه 35–69 أو التكرار السريع = `409 challenge_required` مع تحدٍّ حسابي محلي صالح 10 دقائق (3 محاولات، مرتبط ببصمة المحتوى) وتوكن نموذج جديد؛ الإجابة الخاطئة = `400 challenge_invalid` مع توكن جديد. النقاط ≥70 تُحفظ `status:"spam"` محجورة دون تنبيه. الرسائل العادية تُحفظ `status:"inbox"` ويُرسل التنبيه بحد أقصى 5/ساعة. الاحتفاظ منفصل: آخر 500 وارد وآخر 200 سبام. الرد الناجح لا يكشف حالة الحجر/التكرار. الحقل `website` يجب أن يبقى فارغاً؛ إن امتلأ يرد الخادم نجاحاً شكلياً دون حفظ أو تنبيه |
| `GET /api/messages` | 🔐 | كل الرسائل |
| `PATCH /api/messages/:id/read` | 🔐 | تعليم رسالة واحدة كمقروءة (`404` إن لم توجد) |
| `PATCH /api/messages/:id/not-spam` | 🔐 | نقل رسالة محجورة إلى الوارد وتعليمها غير مقروءة (استعادة إيجابية كاذبة) |
| `DELETE /api/messages/:id` | 🔐 | حذف رسالة واحدة (`404` إن لم توجد) |

> لا يوجد `POST /api/messages` لاستبدال الصندوق كاملاً: هذا يمنع ضياع رسائل وصلت أثناء فتح لوحة الإدارة.

### 5.3 الدخول والتنبيهات

| الطريقة والمسار | الوصول | الوصف |
| :--- | :-: | :--- |
| `POST /api/verify-admin` | 🌐 (محدود) | **جسم:** `{code}`. **نجاح:** `{success:true, token}`. **فشل:** `401 {success:false, error}` |
| `POST /api/request-otp` | 🌐 (محدود) | يولّد رمزاً ويرسله. **الرد:** `{success, codeSent, channels[], message}` (لا يتضمن الرمز ولا عنوان البريد أبداً) |
| `POST /api/visit` | 🌐 (محدود) | **جسم:** `{lang}`. يرسل تنبيه زيارة إلى تيليغرام **فقط** إن كان `visitAlertsEnabled` مفعلاً في لوحة الإدارة، ويتجاهل الروبوتات وأدوات المراقبة (حسب `User-Agent`). يرد دائماً `{success:true}` |
| `POST /api/notify-telegram` | 🔐 | **جسم:** `{message}` (HTML). يستخدم بيانات `.env` فقط. (يُستخدم لزر الاختبار) |
| `POST /api/notify-email` | 🔐 | **جسم:** `{to?, subject, body}`. يرسل عبر SMTP، وإن لم يُضبط SMTP يكتفي بتسجيل الرسالة في السجل ويرد نجاحاً مع تنبيه نصي |
| `GET /api/integrations-status` | 🔐 | `{telegram:boolean, email:boolean}` — هل الإعدادات موجودة في `.env` (دون كشف القيم) |

### 5.4 الصور

| الطريقة والمسار | الوصول | الوصف |
| :--- | :-: | :--- |
| `POST /api/upload-image` | 🔐 | **جسم:** `{base64Data, fileName}` حيث `base64Data` رابط `data:image/(png\|jpeg\|webp\|gif);base64,...`. **الفحوص:** الحجم ≤ 5MB وأكبر من 100 بايت؛ **نوع الملف الحقيقي** يُحدَّد من أول بايتات الملف (PNG/JPEG/GIF/WEBP) لا من الاسم أو MIME. **الحفظ:** `src/assets/images/user_upload_<وقت>_<عشوائي>.<ext>`. **الرد:** `{success, imageUrl:"/src/assets/images/..."}` |
| `GET /api/github` | 🌐 (محدود) | حساب GitHub المضبوط في لوحة الإدارة (أو `amr88nzzal`): `{user:{followers,created_at,location}, calendar:{total, days:[{date,count,level}]}}`. يخزَّن 15 دقيقة (ودقيقة واحدة إن فشل أحد الجزأين)، وعند فشل GitHub يعيد آخر نسخة مخزّنة أو `null` لكل جزء على حدة. المخطط يُقرأ من `github.com/users/{name}/contributions` (صفحة عامة غير موثّقة رسمياً) عبر `parseContributionCalendar` |

---

## 6. التنبيهات: متى يُرسل ماذا؟

| الحدث | تيليغرام | بريد |
| :--- | :--- | :--- |
| رسالة عادية من نموذج التواصل | إن كان `telegramEnabled` مفعلاً في لوحة الإدارة **و** `.env` مضبوط، وبحد إجمالي 5 تنبيهات/ساعة | إن كان `emailEnabled` مفعلاً (الافتراضي نعم) **و** SMTP مضبوط، وبنفس حد 5/ساعة؛ الوجهة: بريد لوحة الإدارة ثم `EMAIL_ALERT_ADDRESS` ثم `SMTP_USER`. الرسائل المحجورة/المكررة لا تُطلق تنبيهاً أبداً |
| زيارة جديدة | إن كان `visitAlertsEnabled` مفعلاً **و** `.env` مضبوط | — |
| رمز دخول مؤقت (OTP) | دائماً إن كان `.env` مضبوطاً | دائماً إن كان SMTP مضبوطاً |

**حماية من الحقن:** نصوص الزائر تُمرَّر عبر `escapeHtml` قبل وضعها في رسائل Telegram (HTML) أو في قالب البريد.

---

## 7. الملفات الثابتة والتخزين

| المسار | الوصف |
| :--- | :--- |
| `data/portfolio-store.json` | المحتوى المعدَّل من لوحة الإدارة |
| `data/messages-store.json` | الرسائل (مصفوفة، الأحدث أولاً؛ احتفاظ منفصل: 500 وارد + 200 سبام محجور) |
| `data/contact-guard.json` | حالة حماية التواصل: بصمات HMAC للـ IP/البريد/المحتوى والتوكنات المستهلكة ومحاولات التحدي وأوقات التنبيهات، مع تقليم تلقائي وحدود حجم. لا IP أو بريد صريح |
| `src/assets/images/` | الصور المرفوعة وصور المشاريع (تُخدَّم على `/src/assets/images`) |

> مجلد `data/` يُنشأ تلقائياً عند الإقلاع، وهو **خارج Git** (`.gitignore`) وفي Docker على وحدة دائمة `portfolio_data`.

---

## 8. أمثلة طلبات (curl)

```bash
# إرسال رسالة تواصل: اجلب توكن النموذج أولاً، انتظر 4 ثوانٍ على الأقل، ثم أرسل
TOKEN=$(curl -s https://amrodev.com/api/contact-token | jq -r .formToken)
sleep 5
curl -X POST https://amrodev.com/api/contact \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Test\",\"email\":\"test@example.com\",\"subject\":\"Hi\",\"message\":\"Hello\",\"website\":\"\",\"formToken\":\"$TOKEN\"}"

# الدخول ثم قراءة الرسائل
TOKEN=$(curl -s -X POST https://amrodev.com/api/verify-admin \
  -H 'Content-Type: application/json' -d '{"code":"ADMIN_PASSWORD"}' | jq -r .token)
curl -H "Authorization: Bearer $TOKEN" https://amrodev.com/api/messages
```

## 9. دوال الخادم القابلة للاختبار (`backend/utils.ts` و`backend/contactGuard.ts`)

دوال نقية بلا Express، يستوردها `server.ts` وتغطيها الاختبارات:

| الدالة | الوظيفة |
| :--- | :--- |
| `safeEqual`, `escapeHtml`, `EMAIL_PATTERN` | مقارنة آمنة، تهريب HTML، فحص البريد |
| `createSessionTokens(secret, ttl)` | `sign()` و`verify()` لجلسات الإدارة |
| `createRateLimiter()` | `check(key, max, windowMs)` و`cleanup()` لتحديد المعدل |
| `detectImageType(buffer)` | نوع الصورة الحقيقي من أول البايتات |
| `UPLOAD_NAME`, `referencedImageFiles`, `orphanedUploads` | منطق حذف الصور المرفوعة غير المستخدمة |
| `sanitizeTelegramToken`, `isBotUserAgent` | تنظيف التوكن، وكشف الروبوتات |
| `issue/verifyContactFormToken` | توكن نموذج موقّع، حد أدنى للعمر، انتهاء، منع إعادة الاستخدام |
| `scoreContactMessage`, `evaluateContactGuard` | نقاط سبام المحتوى، الحدود المستمرة، التكرار، وطلب التحدي |
| `issue/verifyContactChallenge` | تحدٍّ حسابي محلي موقّع مرتبط بالمحتوى، انتهاء ومحاولات محدودة |
| `canSendContactNotification`, `retainContactMessages`, `pruneContactGuardState` | قاطع التنبيهات، احتفاظ منفصل للوارد/السبام، وتقليم حالة الحماية |

> منطق جديد في الخادم؟ ضعه هنا كدالة نقية وأضف له اختباراً (`docs/09-testing.md`).

## 10. رموز الأخطاء الشائعة

| الرمز | المعنى |
| :-: | :--- |
| `400` | بيانات ناقصة أو غير صالحة (بريد خاطئ، صورة ليست صورة، بنية محتوى ناقصة) |
| `401` | لا توكن أو منتهٍ أو كلمة مرور خاطئة |
| `404` | رسالة غير موجودة |
| `409` | يلزم حل تحدٍّ حسابي قصير قبل قبول رسالة التواصل |
| `413` | جسم الطلب أو صورة أكبر من الحد |
| `415` | نوع محتوى غير JSON في نموذج التواصل |
| `429` | تجاوز حد الطلبات |
| `500` | خطأ داخلي (راجع `docker compose logs`) |
