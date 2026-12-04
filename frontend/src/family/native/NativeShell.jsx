/**
 * FAMILY: start-up work for the Android app, inside the router: shared
 * files open the import page, Health Connect imports when due, the sync
 * chip. Renders nothing in the browser.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { App } from '@capacitor/app';
import { useAuth } from '../../contexts/AuthContext';
import { isNativeApp } from './platform';
import { listenForShares } from './share';
import { importHealthIfDue } from './healthConnect';
import SyncChip from './SyncChip';

export default function NativeShell() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const native = isNativeApp();

  useEffect(() => {
    if (!native || !isAuthenticated) return undefined;
    return listenForShares(navigate);
  }, [native, isAuthenticated, navigate]);

  useEffect(() => {
    if (!native || !isAuthenticated) return undefined;
    importHealthIfDue();
    const handle = App.addListener('resume', () => importHealthIfDue());
    return () => {
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native, isAuthenticated]);

  useEffect(() => {
    if (!native) return undefined;
    // Android back button: go back in the app, leave it from the first page
    const handle = App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back();
      else App.exitApp();
    });
    return () => {
      Promise.resolve(handle).then(h => h?.remove?.());
    };
  }, [native]);

  return native ? <SyncChip /> : null;
}
