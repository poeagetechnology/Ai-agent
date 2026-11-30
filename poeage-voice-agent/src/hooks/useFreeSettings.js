import { useEffect, useState } from 'react';
import { getFreeSettings } from '../lib/freeSettings.js';

/** Live view of the browser-only free engine settings (Gemini key, speech options). */
export function useFreeSettings() {
  const [settings, setSettings] = useState(getFreeSettings);
  useEffect(() => {
    const refresh = () => setSettings(getFreeSettings());
    window.addEventListener('poeage-free-settings', refresh);
    return () => window.removeEventListener('poeage-free-settings', refresh);
  }, []);
  return settings;
}
