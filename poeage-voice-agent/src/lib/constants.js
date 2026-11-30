export const APP_NAME = 'Poeage AI Voice Agent';
export const COMPANY = 'Poeage Technology Private Limited';

export const VOICES = [
  { id: 'marin', label: 'Marin', hint: 'Clear and warm (recommended)' },
  { id: 'cedar', label: 'Cedar', hint: 'Deep and calm (recommended)' },
  { id: 'alloy', label: 'Alloy', hint: 'Neutral and balanced' },
  { id: 'ash', label: 'Ash', hint: 'Confident and direct' },
  { id: 'ballad', label: 'Ballad', hint: 'Expressive and smooth' },
  { id: 'coral', label: 'Coral', hint: 'Friendly and bright' },
  { id: 'echo', label: 'Echo', hint: 'Steady and clear' },
  { id: 'sage', label: 'Sage', hint: 'Gentle and thoughtful' },
  { id: 'shimmer', label: 'Shimmer', hint: 'Light and upbeat' },
  { id: 'verse', label: 'Verse', hint: 'Dynamic and lively' },
];

export const LANGUAGES = [
  { id: 'auto', label: 'Auto (Tamil + English)', short: 'Auto' },
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'ta', label: 'தமிழ் (Tamil)', short: 'தமிழ்' },
];

export const LANGUAGE_CHOICES = [{ id: 'default', label: "Agent's default", short: 'Default' }, ...LANGUAGES];

export const ACCENTS = {
  blue: { dot: 'bg-blue-500', ring: 'ring-blue-500/40', text: 'text-blue-300', soft: 'bg-blue-500/15' },
  cyan: { dot: 'bg-cyan-400', ring: 'ring-cyan-400/40', text: 'text-cyan-300', soft: 'bg-cyan-400/15' },
  indigo: { dot: 'bg-indigo-500', ring: 'ring-indigo-500/40', text: 'text-indigo-300', soft: 'bg-indigo-500/15' },
  violet: { dot: 'bg-violet-500', ring: 'ring-violet-500/40', text: 'text-violet-300', soft: 'bg-violet-500/15' },
  emerald: { dot: 'bg-emerald-500', ring: 'ring-emerald-500/40', text: 'text-emerald-300', soft: 'bg-emerald-500/15' },
  amber: { dot: 'bg-amber-500', ring: 'ring-amber-500/40', text: 'text-amber-300', soft: 'bg-amber-500/15' },
};

export const REALTIME_CALLS_URL = 'https://api.openai.com/v1/realtime/calls';

export const DEFAULT_PREFERENCES = {
  language: 'default',
  engine: 'free',
  defaultAgentId: null,
  showTranscript: true,
  autoGreeting: true,
};

export const accentOf = (name) => ACCENTS[name] || ACCENTS.blue;
export const languageLabel = (id) => LANGUAGES.find((item) => item.id === id)?.short || id;
