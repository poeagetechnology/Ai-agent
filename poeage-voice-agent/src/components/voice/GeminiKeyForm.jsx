import { useMemo, useState } from 'react';
import { Check, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { ErrorNotice } from '../ui/Feedback.jsx';
import { TextInput } from '../ui/Fields.jsx';
import { candidateModels, streamGemini } from '../../lib/gemini.js';
import { GEMINI_MODELS, getFreeSettings, saveFreeSettings } from '../../lib/freeSettings.js';

/** Saves the user's free Gemini API key (browser-only) and verifies it with a tiny request. */
export function GeminiKeyForm({ onSaved, compact = false }) {
  const [key, setKey] = useState(() => getFreeSettings().geminiKey);
  const [state, setState] = useState({ status: 'idle', message: '' });
  const [model, setModel] = useState(() => getFreeSettings().geminiModel);
  const options = useMemo(() => candidateModels(model, GEMINI_MODELS), [model]);

  const test = async () => {
    const apiKey = key.trim();
    if (!apiKey) return setState({ status: 'error', message: 'Paste your Gemini API key first.' });
    setState({ status: 'testing', message: '' });
    try {
      const result = await streamGemini({
        apiKey,
        models: options,
        messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      });
      saveFreeSettings({ geminiKey: apiKey, geminiModel: result.model });
      setModel(result.model);
      setState({ status: 'ok', message: `Key works. Using model ${result.model}.` });
      onSaved?.();
    } catch (error) {
      setState({ status: 'error', message: error?.message || 'The key could not be verified.' });
    }
  };

  return (
    <div className="space-y-3">
      <TextInput
        label="Gemini API key"
        type="password"
        autoComplete="off"
        value={key}
        onChange={(event) => setKey(event.target.value)}
        placeholder="AIza..."
        hint="Free from Google AI Studio. Stored only in this browser and sent only to Google."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button icon={state.status === 'testing' ? Loader2 : KeyRound} onClick={test} loading={state.status === 'testing'} size={compact ? 'sm' : 'md'}>
          Save and test key
        </Button>
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-400 hover:text-brand-300">
          Get a free key
        </a>
        {state.status === 'ok' && (
          <span className="flex items-center gap-1 text-sm text-emerald-300"><Check className="h-4 w-4" /> {state.message}</span>
        )}
      </div>
      {state.status === 'error' && <ErrorNotice message={state.message} />}
    </div>
  );
}
