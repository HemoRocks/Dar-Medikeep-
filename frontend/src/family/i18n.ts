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
