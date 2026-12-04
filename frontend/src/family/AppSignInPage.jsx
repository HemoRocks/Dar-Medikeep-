/**
 * FAMILY: /app-sign-in, opened in the phone's browser by the Dar app
 * (native/appSignIn.js). Signed in here, it gets a one-time code and sends
 * it back to the app.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconDeviceMobile } from '@tabler/icons-react';
import { apiService } from '../services/api';

export default function AppSignInPage() {
  const { t } = useTranslation('family');
  const location = useLocation();
  const [link, setLink] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const challenge = new URLSearchParams(location.search).get('c');
    if (!challenge) {
      setFailed(true);
      return;
    }
    apiService
      .post('/family/app-link/code', { challenge })
      .then(data => {
        const target = `app.dar.family://signed-in?code=${encodeURIComponent(data.code)}`;
        setLink(target);
        window.location.href = target;
      })
      .catch(() => setFailed(true));
  }, [location.search]);

  return (
    <div className="dar-app-handoff">
      <div className="dar-app-handoff-card">
        <div className="dar-app-handoff-icon">
          <IconDeviceMobile size={28} stroke={1.6} aria-hidden="true" />
        </div>
        <h1 className="dar-app-handoff-title">
          {failed ? t('appSignIn.failed') : t('appSignIn.title')}
        </h1>
        <p className="dar-app-handoff-text">
          {failed ? t('appSignIn.failedText') : t('appSignIn.text')}
        </p>
        {link && (
          <a className="dar-app-handoff-btn" href={link}>
            {t('appSignIn.open')}
          </a>
        )}
      </div>
    </div>
  );
}
