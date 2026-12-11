/**
 * FAMILY: Dar home greeting (design board "Dashboard"): today's date as a
 * quiet eyebrow, then "Good morning, Mona" in the serif display face.
 * Replaces upstream's indigo "MediKeep Dashboard" welcome banner.
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { IconFileText } from '@tabler/icons-react';

const GREETINGS = {
  morning: 'Good morning',
  afternoon: 'Good afternoon',
  evening: 'Good evening',
};

export function greetingKey(hour) {
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

// Weekday in the UI language, date as DD/MM/YYYY with Western digits.
export function todayLabel(date, language) {
  const weekday = new Intl.DateTimeFormat(language || 'en', {
    weekday: 'long',
  }).format(date);
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return { weekday, date: `${dd}/${mm}/${date.getFullYear()}` };
}

export default function DarGreeting({ name, now = new Date() }) {
  const { t, i18n } = useTranslation('family');
  const navigate = useNavigate();
  const { weekday, date } = todayLabel(now, i18n.language);
  const part = greetingKey(now.getHours());
  const hello = t(`home.${part}`, GREETINGS[part]);

  return (
    <header className="dar-greeting">
      <div className="dar-greeting-text">
        <div className="dar-greeting-date">
          {weekday} <span className="dar-num">{date}</span>
        </div>
        <h1 className="dar-greeting-hello">
          {name
            ? t('home.helloName', {
                defaultValue: '{{hello}}, {{name}}',
                hello,
                name,
              })
            : hello}
        </h1>
      </div>
      <button
        type="button"
        className="dar-btn-secondary"
        onClick={() => navigate('/reports/doctor-visit')}
      >
        <IconFileText size={22} stroke={1.6} aria-hidden="true" />
        {t('home.doctorReport', 'Doctor report')}
      </button>
    </header>
  );
}
