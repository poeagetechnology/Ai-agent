import { containsTamil } from './instructions.js';

export const RECOGNITION_LANGS = { en: 'en-IN', ta: 'ta-IN' };

export function getRecognitionClass() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export const speechSupport = () => ({
  recognition: Boolean(getRecognitionClass()),
  synthesis: 'speechSynthesis' in window,
});

/** Thin wrapper over the browser SpeechRecognition API with the callbacks the voice hook needs. */
export function createRecognizer({ lang, onInterim, onFinal, onSpeechStart, onError, onEnd }) {
  const Recognition = getRecognitionClass();
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onspeechstart = () => onSpeechStart?.();
  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) {
        if (transcript.trim()) onFinal?.(transcript.trim());
      } else {
        interim += transcript;
      }
    }
    if (interim.trim()) onInterim?.(interim.trim());
  };
  recognition.onerror = (event) => onError?.(event.error);
  recognition.onend = () => onEnd?.();

  return {
    start: () => recognition.start(),
    stop: () => recognition.stop(),
    abort: () => recognition.abort(),
  };
}

function loadVoices() {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const now = synth.getVoices();
    if (now.length > 0) return resolve(now);
    const done = () => {
      synth.removeEventListener('voiceschanged', done);
      resolve(synth.getVoices());
    };
    synth.addEventListener('voiceschanged', done);
    setTimeout(done, 1500);
  });
}

export async function listVoices() {
  if (!('speechSynthesis' in window)) return [];
  return loadVoices();
}

/** Picks the best installed voice for a language ('en' or 'ta'), honouring a saved voice name. */
export function pickVoice(voices, language, preferredName) {
  if (preferredName) {
    const saved = voices.find((voice) => voice.name === preferredName);
    if (saved) return saved;
  }
  const order =
    language === 'ta'
      ? [(v) => v.lang === 'ta-IN', (v) => v.lang.toLowerCase().startsWith('ta')]
      : [(v) => v.lang === 'en-IN', (v) => v.lang === 'en-US', (v) => v.lang === 'en-GB', (v) => v.lang.toLowerCase().startsWith('en')];
  for (const test of order) {
    const found = voices.find(test);
    if (found) return found;
  }
  return null;
}

/**
 * Sequential text-to-speech queue on top of speechSynthesis. Each sentence is its own utterance
 * (Chrome silently stops very long utterances) and can be cancelled instantly for interruptions.
 */
export function createSpeaker({ getSettings, onSpeakingChange }) {
  const synth = window.speechSynthesis;
  let voices = [];
  let pending = 0;

  loadVoices().then((list) => {
    voices = list;
  });

  const setPending = (delta) => {
    const before = pending > 0;
    pending = Math.max(0, pending + delta);
    const after = pending > 0;
    if (before !== after) onSpeakingChange?.(after);
  };

  return {
    speak(text) {
      const settings = getSettings();
      const language = containsTamil(text) ? 'ta' : 'en';
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(voices.length ? voices : synth.getVoices(), language, language === 'ta' ? settings.voiceTa : settings.voiceEn);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = RECOGNITION_LANGS[language];
      }
      utterance.rate = settings.speechRate || 1;

      return new Promise((resolve) => {
        setPending(1);
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          setPending(-1);
          resolve();
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        synth.speak(utterance);
      });
    },
    cancel() {
      synth.cancel();
    },
    get speaking() {
      return pending > 0;
    },
    hasVoiceFor(language) {
      return Boolean(pickVoice(voices.length ? voices : synth.getVoices(), language, ''));
    },
  };
}
