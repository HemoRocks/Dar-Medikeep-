/**
 * FAMILY: strings for family-only features, kept in their own "family"
 * namespace so upstream locale files are never edited.
 */
import i18n from 'i18next';

const en = {
  nav: {
    calendar: 'Calendar',
    home: 'Home',
    medicines: 'Medicines',
    doctors: 'Doctors',
    more: 'More',
    tabBar: 'Main sections',
  },
  install: {
    title: 'Keep Dar on your home screen',
    why: 'Open it in one tap, like any other app.',
    add: 'Add to home screen',
    notNow: 'Not now',
    close: 'Close',
    share: 'Share',
    menu: 'Menu',
    iosBefore: 'Tap',
    iosAfter: 'below, then "Add to Home Screen".',
    androidBefore: 'Tap the browser menu',
    androidAfter: 'then "Add to Home screen".',
  },
  pdfPassword: {
    title: 'This PDF is locked',
    body: '{{name}} needs a password. Clinics usually use the birth date, but this one is different.',
    label: 'Password',
    wrong: 'That password did not open it. Try again.',
    open: 'Open and save',
    cancel: 'Cancel',
  },
  glucose: {
    unitLabel: 'Unit your meter shows',
    min: 'Blood glucose must be at least 1.1 mmol/L',
    max: 'Blood glucose cannot exceed 44.4 mmol/L',
  },
  signIn: {
    keepSignedIn: 'Keep me signed in',
    passkey: 'Sign in with a passkey',
    passkeyWaiting: 'Waiting for your passkey…',
    passkeyFailed: 'That passkey did not work. Try again or use your password.',
    passkeyUnknown:
      'This passkey is not saved in Dar. Sign in with your password, then add it in Settings.',
    passkeyNeedsHttps: 'Passkeys only work on the https address of Dar.',
  },
  passkeys: {
    title: 'Passkeys',
    intro:
      'Sign in with Face ID, a fingerprint or your screen lock instead of a password. Add one on each phone or computer you use.',
    add: 'Add a passkey on this device',
    adding: 'Follow your device…',
    added: 'Passkey added. Next time, choose it when you sign in.',
    none: 'No passkeys yet.',
    added_on: 'Added {{date}}',
    lastUsed: 'last used {{date}}',
    remove: 'Remove',
    removeConfirm:
      'Remove the passkey "{{name}}"? You can still sign in with your password.',
    removed: 'Passkey removed.',
    failed: 'The passkey could not be added.',
    exists: 'This device already has a passkey for Dar.',
    needsHttps:
      'Passkeys need the https address of Dar (the one ending in .ts.net).',
    unsupported: 'This browser cannot make passkeys.',
  },
  confirm: {
    title: 'Please confirm',
    ok: 'Yes',
    cancel: 'Cancel',
  },
  calendar: {
    title: 'Calendar',
    everyone: 'Everyone',
    addAppointment: 'Add appointment',
    addFor: 'Add appointment for',
    upcoming: 'Upcoming',
    noUpcoming: 'No upcoming appointments.',
    noneOnDay: 'Nothing on this day.',
    today: 'Today',
    allDay: 'Any time',
    showUpcoming: 'Show upcoming',
    loadFailed: 'Could not load appointments.',
    openVisits: 'Open in Visits',
    pickMember: 'Who is this appointment for?',
  },
};

const ar: typeof en = {
  nav: {
    calendar: 'التقويم',
    home: 'الرئيسية',
    medicines: 'الأدوية',
    doctors: 'الأطباء',
    more: 'المزيد',
    tabBar: 'الأقسام الرئيسية',
  },
  install: {
    title: 'احتفظ بدار على الشاشة الرئيسية',
    why: 'افتحه بلمسة واحدة مثل أي تطبيق آخر.',
    add: 'إضافة إلى الشاشة الرئيسية',
    notNow: 'ليس الآن',
    close: 'إغلاق',
    share: 'مشاركة',
    menu: 'القائمة',
    iosBefore: 'اضغط على',
    iosAfter: 'في الأسفل، ثم "إضافة إلى الشاشة الرئيسية".',
    androidBefore: 'اضغط على قائمة المتصفح',
    androidAfter: 'ثم "إضافة إلى الشاشة الرئيسية".',
  },
  pdfPassword: {
    title: 'هذا الملف مقفل',
    body: 'يحتاج {{name}} إلى كلمة مرور. تستخدم العيادات عادةً تاريخ الميلاد، لكن هذا الملف مختلف.',
    label: 'كلمة المرور',
    wrong: 'كلمة المرور هذه لم تفتح الملف. حاول مرة أخرى.',
    open: 'فتح وحفظ',
    cancel: 'إلغاء',
  },
  glucose: {
    unitLabel: 'الوحدة التي يعرضها جهازك',
    min: 'يجب ألا يقل سكر الدم عن 1.1 ملمول/لتر',
    max: 'يجب ألا يزيد سكر الدم عن 44.4 ملمول/لتر',
  },
  signIn: {
    keepSignedIn: 'إبقائي مسجلاً للدخول',
    passkey: 'الدخول بمفتاح المرور',
    passkeyWaiting: 'بانتظار مفتاح المرور…',
    passkeyFailed: 'لم ينجح مفتاح المرور. حاول مرة أخرى أو استخدم كلمة المرور.',
    passkeyUnknown:
      'مفتاح المرور هذا غير محفوظ في دار. ادخل بكلمة المرور ثم أضفه من الإعدادات.',
    passkeyNeedsHttps: 'مفاتيح المرور تعمل فقط على عنوان https الخاص بدار.',
  },
  passkeys: {
    title: 'مفاتيح المرور',
    intro:
      'ادخل باستخدام Face ID أو بصمة الإصبع أو قفل الشاشة بدلاً من كلمة المرور. أضف مفتاحاً على كل هاتف أو حاسوب تستخدمه.',
    add: 'إضافة مفتاح مرور على هذا الجهاز',
    adding: 'اتبع التعليمات على جهازك…',
    added: 'تمت إضافة مفتاح المرور. اختره في المرة القادمة عند الدخول.',
    none: 'لا توجد مفاتيح مرور بعد.',
    added_on: 'أضيف في {{date}}',
    lastUsed: 'آخر استخدام {{date}}',
    remove: 'إزالة',
    removeConfirm:
      'إزالة مفتاح المرور "{{name}}"؟ يمكنك الدخول بكلمة المرور كما هو.',
    removed: 'تمت إزالة مفتاح المرور.',
    failed: 'تعذّرت إضافة مفتاح المرور.',
    exists: 'هذا الجهاز لديه مفتاح مرور لدار بالفعل.',
    needsHttps:
      'مفاتيح المرور تحتاج عنوان https الخاص بدار (الذي ينتهي بـ ‎.ts.net).',
    unsupported: 'هذا المتصفح لا يستطيع إنشاء مفاتيح مرور.',
  },
  confirm: {
    title: 'يرجى التأكيد',
    ok: 'نعم',
    cancel: 'إلغاء',
  },
  calendar: {
    title: 'التقويم',
    everyone: 'الجميع',
    addAppointment: 'إضافة موعد',
    addFor: 'إضافة موعد لـ',
    upcoming: 'القادمة',
    noUpcoming: 'لا توجد مواعيد قادمة.',
    noneOnDay: 'لا شيء في هذا اليوم.',
    today: 'اليوم',
    allDay: 'أي وقت',
    showUpcoming: 'عرض القادمة',
    loadFailed: 'تعذّر تحميل المواعيد.',
    openVisits: 'فتح في الزيارات',
    pickMember: 'لمن هذا الموعد؟',
  },
};

export function installFamilyI18n() {
  i18n.addResourceBundle('en', 'family', en, true, false);
  i18n.addResourceBundle('ar', 'family', ar, true, false);
}
