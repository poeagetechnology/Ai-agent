const OPTIONS = [
  { id: 'free', label: 'Free', hint: 'Browser speech + Gemini' },
  { id: 'openai', label: 'OpenAI Realtime', hint: 'Premium, paid' },
];

export function EngineSwitch({ value, onChange, disabled }) {
  return (
    <div className="flex gap-1 rounded-xl border border-white/10 bg-navy-900/60 p-1" role="radiogroup" aria-label="AI engine">
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          disabled={disabled}
          title={option.hint}
          onClick={() => onChange(option.id)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${value === option.id ? 'bg-brand-500/25 text-white' : 'text-slate-400 hover:text-white'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
