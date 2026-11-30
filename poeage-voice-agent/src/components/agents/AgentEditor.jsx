import { useState } from 'react';
import { Modal } from '../ui/Feedback.jsx';
import { Button } from '../ui/Button.jsx';
import { SelectInput, TextArea, TextInput, Toggle } from '../ui/Fields.jsx';
import { ErrorNotice } from '../ui/Feedback.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { ACCENTS, LANGUAGES, VOICES } from '../../lib/constants.js';
import { createAgent, emptyAgent, updateAgent } from '../../services/agentService.js';
import { friendlyError } from '../../lib/errors.js';

const LIMITS = { name: 60, description: 240, personality: 600, greeting: 400, instructions: 4000 };

function toForm(agent, template) {
  if (agent) return { ...emptyAgent(), ...pick(agent) };
  if (template) return { ...emptyAgent(), ...pick(template), name: `${template.name} (copy)` };
  return emptyAgent();
}

function pick(agent) {
  return {
    name: agent.name || '',
    description: agent.description || '',
    instructions: agent.instructions || '',
    personality: agent.personality || '',
    greeting: agent.greeting || '',
    voice: agent.voice || 'marin',
    language: agent.language || 'auto',
    accent: agent.accent || 'blue',
    enabled: agent.enabled !== false,
  };
}

/** Create / edit dialog, mounted only while open. `ownerId` null creates a system agent (admin only, enforced by rules). */
export function AgentEditor({ agent, template, ownerId, onClose }) {
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(agent, template));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));
  const valid = form.name.trim() && form.instructions.trim();

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      if (agent) await updateAgent(agent.id, form);
      else await createAgent(ownerId, form);
      toast.success(agent ? 'Agent updated.' : 'Agent created.');
      onClose();
    } catch (err) {
      setError(friendlyError(err, 'The agent could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={agent ? 'Edit agent' : 'New agent'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!valid}>{agent ? 'Save changes' : 'Create agent'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorNotice message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Name" value={form.name} maxLength={LIMITS.name} onChange={set('name')} placeholder="e.g. Sales Assistant" required />
          <TextInput label="Short description" value={form.description} maxLength={LIMITS.description} onChange={set('description')} placeholder="What is this agent for?" />
        </div>
        <TextArea
          label="Instructions"
          hint="What the agent should do. Be specific about its role, scope and boundaries."
          rows={6}
          value={form.instructions}
          maxLength={LIMITS.instructions}
          onChange={set('instructions')}
          className="tamil"
          required
        />
        <TextArea
          label="Personality and tone"
          hint="e.g. calm, witty, formal, encouraging."
          rows={2}
          value={form.personality}
          maxLength={LIMITS.personality}
          onChange={set('personality')}
          className="tamil"
        />
        <TextArea
          label="Opening line (optional)"
          hint="How the agent should start a new voice session. Leave empty to wait for the user."
          rows={2}
          value={form.greeting}
          maxLength={LIMITS.greeting}
          onChange={set('greeting')}
          className="tamil"
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectInput label="Voice" value={form.voice} onChange={set('voice')} options={VOICES.map((v) => ({ value: v.id, label: `${v.label} - ${v.hint}` }))} />
          <SelectInput label="Language" value={form.language} onChange={set('language')} options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))} />
          <SelectInput label="Colour" value={form.accent} onChange={set('accent')} options={Object.keys(ACCENTS).map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) }))} />
        </div>
        <Toggle label="Enabled" description="Disabled agents cannot be selected for new conversations." checked={form.enabled} onChange={(enabled) => setForm((prev) => ({ ...prev, enabled }))} />
      </div>
    </Modal>
  );
}
