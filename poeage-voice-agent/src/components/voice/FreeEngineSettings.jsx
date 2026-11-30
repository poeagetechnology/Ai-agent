import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { SelectInput, TextInput, Toggle } from '../ui/Fields.jsx';
import { GeminiKeyForm } from './GeminiKeyForm.jsx';
import { useFreeSettings } from '../../hooks/useFreeSettings.js';
import { saveFreeSettings } from '../../lib/freeSettings.js';
import { listVoices, pickVoice, speechSupport } from '../../lib/speech.js';

function VoiceSetting({ label, language, sample, value, voices, onChange, rate }) {
  const options = [
    { value: '', label: 'Automatic (best installed voice)' },
    ...voices
      .filter((voice) => voice.lang.toLowerCase().startsWith(language))
      .map((voice) => ({ value: voice.name, label: `${voice.name} (${voice.lang})` })),
  ];
  const noVoice = options.length === 1;

  const test = () => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(sample);
    const voice = pickVoice(voices, language, value);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = language === 'ta' ? 'ta-IN' : 'en-IN';
    }
    utterance.rate = rate;
    synth.speak(utterance);
  };

  return (
    <div className="space-y-2">
      <SelectInput
        label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        options={options}
        hint={noVoice ? `No ${language === 'ta' ? 'Tamil' : 'English'} voice is installed on this device. Install one in your system speech settings.` : undefined}
      />
      <Button variant="secondary" size="sm" icon={Volume2} onClick={test}>Test voice</Button>
    </div>
  );
}

/** Settings for the free engine: everything here is stored in this browser only. */
export function FreeEngineSettings() {
  const settings = useFreeSettings();
  const [voices, setVoices] = useState([]);
  const support = speechSupport();

  useEffect(() => {
    let cancelled = false;
    listVoices().then((list) => !cancelled && setVoices(list));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-5">
      <GeminiKeyForm />
      <TextInput
        label="Gemini model (optional)"
        value={settings.geminiModel}
        placeholder="Detected automatically when you test your key"
        onChange={(event) => saveFreeSettings({ geminiModel: event.target.value.trim() })}
        hint="Leave empty to use the newest free model that works with your key."
      />
      {!support.synthesis ? (
        <p className="text-sm text-amber-300">This browser cannot speak replies aloud. Use Chrome, Edge or Safari.</p>
      ) : (
        <>
          <div>
            <label htmlFor="speech-rate" className="label">Speaking speed: {Number(settings.speechRate).toFixed(2)}x</label>
            <input
              id="speech-rate"
              type="range"
              min="0.7"
              max="1.4"
              step="0.05"
              value={settings.speechRate}
              onChange={(event) => saveFreeSettings({ speechRate: Number(event.target.value) })}
              className="w-full accent-brand-500"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <VoiceSetting
              label="English voice"
              language="en"
              sample="Hello! I am your Poeage voice assistant."
              value={settings.voiceEn}
              voices={voices}
              rate={settings.speechRate}
              onChange={(voiceEn) => saveFreeSettings({ voiceEn })}
            />
            <VoiceSetting
              label="Tamil voice"
              language="ta"
              sample="வணக்கம்! நான் உங்கள் குரல் உதவியாளர்."
              value={settings.voiceTa}
              voices={voices}
              rate={settings.speechRate}
              onChange={(voiceTa) => saveFreeSettings({ voiceTa })}
            />
          </div>
        </>
      )}
      <Toggle
        label="Interrupt by speaking"
        description="Stop the assistant as soon as you start talking. Works best with headphones; speakers can cause echo."
        checked={settings.allowBargeIn}
        onChange={(value) => saveFreeSettings({ allowBargeIn: value })}
      />
    </div>
  );
}
