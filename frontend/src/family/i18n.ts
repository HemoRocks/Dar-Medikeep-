/**
 * FAMILY: strings for family-only features, kept in their own "family"
 * namespace so upstream locale files are never edited.
 */
import i18n from 'i18next';

const en = {
  nav: { calendar: 'Calendar' },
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

export function installFamilyI18n() {
  i18n.addResourceBundle('en', 'family', en, true, false);
}
