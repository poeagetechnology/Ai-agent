const KEY = 'poeage.free.settings.v1';

export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];

const DEFAULTS = {
  geminiKey: '',
  geminiModel: '',
  speechRate: 1,
  voiceEn: '',
  voiceTa: '',
  allowBargeIn: false,
};

function read() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * Free-engine settings live only in this browser (localStorage). The Gemini key is never sent to
 * Firebase; it is used solely for direct requests to Google's Gemini API.
 */
export function getFreeSettings() {
  const settings = read();
  const envKey = import.meta.env.VITE_GEMINI_API_KEY || '';
  return { ...settings, geminiKey: settings.geminiKey || envKey };
}

export function saveFreeSettings(patch) {
  const next = { ...read(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('poeage-free-settings'));
  return getFreeSettings();
}

export const hasGeminiKey = () => Boolean(getFreeSettings().geminiKey.trim());
