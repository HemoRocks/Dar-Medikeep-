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
