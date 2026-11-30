import { Bot } from 'lucide-react';
import { accentOf, languageLabel } from '../../lib/constants.js';
import { SelectInput } from '../ui/Fields.jsx';

/** Compact agent chooser (native select for accessibility) with a summary of the selected agent. */
export function AgentSelector({ agents, value, onChange, disabled, label = 'Agent' }) {
  const selected = agents.find((agent) => agent.id === value);
  const accent = accentOf(selected?.accent);
  return (
    <div className="space-y-2">
      <SelectInput
        label={label}
        value={value || ''}
        disabled={disabled || agents.length === 0}
        onChange={(event) => onChange(event.target.value)}
        options={
          agents.length === 0
            ? [{ value: '', label: 'No agents available' }]
            : agents.map((agent) => ({ value: agent.id, label: `${agent.name}${agent.ownerId ? ' (mine)' : ''}` }))
        }
      />
      {selected && (
        <div className={`flex items-start gap-3 rounded-xl p-3 ${accent.soft}`}>
          <Bot className={`mt-0.5 h-4 w-4 shrink-0 ${accent.text}`} />
          <p className="text-xs text-slate-300">
            {selected.description || 'Custom agent'} <span className="text-slate-500">· {languageLabel(selected.language)} · {selected.voice}</span>
          </p>
        </div>
      )}
    </div>
  );
}

export function AgentChips({ agents, value, onChange, disabled }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Agents">
      {agents.map((agent) => {
        const accent = accentOf(agent.accent);
        const active = agent.id === value;
        return (
          <button
            key={agent.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(agent.id)}
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
              active ? 'border-brand-500/60 bg-brand-500/15 text-white' : 'border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${accent.dot}`} />
            {agent.name}
          </button>
        );
      })}
    </div>
  );
}
