# نشر NURSE 33 مجاناً (Android PWA)

## قبل البدء
- هذا أرشيف مصدر المشروع، وليس مجلد `dist` مبنياً. لا ترفعه إلى Netlify Drop كأنه موقع جاهز.
- لم يكتمل بناء Vite محلياً في بيئة التجهيز لأن اتصال npm انتهت مهلته. إعداد Netlify أدناه يبني المشروع على خوادمه.
- لا تضع Appwrite API Key أو QR Secret في ملفات الواجهة. هذه الأسرار تبقى داخل Environment Variables في Appwrite Function فقط.

## النشر عبر GitHub + Netlify
1. أنشئ مستودع GitHub جديداً باسم `nurse33-attendance` واجعله Private إن أمكن.
2. ارفع محتويات هذا المجلد إلى جذر المستودع (المجلدات `frontend` و`backend` وملف `netlify.toml` وغيرها).
3. افتح Netlify وسجّل الدخول، ثم اختر **Add new site → Import an existing project**.
4. اربط GitHub واختر مستودع `nurse33-attendance`.
5. سيقرأ Netlify إعداد `netlify.toml` تلقائياً: Base directory `frontend`، Build command `npm install --no-audit --no-fund && npm run build`، Publish directory `dist`.
6. اضغط Deploy. انتظر حتى يظهر رابط الموقع `https://....netlify.app`.
7. في Appwrite Console افتح مشروع NURSE 33 ثم Apps / Platforms، وافتح Web App الموجودة وأضف اسم المضيف فقط كما يظهر في رابط Netlify، مثلاً `example.netlify.app` (من دون `https://` أو مسار). احتفظ بـ `localhost` للاختبار المحلي.
8. افتح رابط Netlify على Android Chrome وجرّب تسجيل دخول المشرف. الكاميرا تحتاج HTTPS؛ رابط Netlify يوفر HTTPS.

## تنبيه مهم قبل اعتماد النظام
- وظيفة الدخول تتطلب أن يكون حساب Appwrite موجوداً في Auth وأن يقابله سجل Staff بحالة `active`.
- إصدار QR الحالي يتحقق من مطابقة الاسم والرقم مع كشف الطلاب، لكنه لا يثبت هوية حامل الهاتف بمفرده.
- الواجهة الحالية تحفظ بعض بيانات العرض محلياً، لكن المزامنة الكاملة والاستعادة بين الأجهزة ليست مكتملة.
- أزرار تعديل/حذف السجل في الواجهة الحالية محلية وليست متصلة بعد بعمليات تعديل/حذف سحابية؛ لا تعتمد عليها لتغيير السجل الرسمي.
- لم يتم اختبار تسجيل الدخول أو المسح الفعلي من هذا الأرشيف على حساب Appwrite الخاص بك.

## إذا فشل البناء
أرسل نص قسم Deploy log من Netlify، خصوصاً أول سطر يبدأ بـ `Error` وآخر 30 سطراً. لا ترسل أي مفاتيح أو كلمات مرور.
