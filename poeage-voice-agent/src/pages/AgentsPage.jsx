import { useState } from 'react';
import { Mic, Pencil, Plus, Trash2, Copy, Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgents } from '../context/AgentsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { AgentEditor } from '../components/agents/AgentEditor.jsx';
import { Badge, ConfirmDialog, EmptyState, ErrorNotice, PageHeader, Spinner } from '../components/ui/Feedback.jsx';
import { Button } from '../components/ui/Button.jsx';
import { accentOf, languageLabel } from '../lib/constants.js';
import { deleteAgent, setAgentEnabled } from '../services/agentService.js';
import { friendlyError } from '../lib/errors.js';

export function AgentCard({ agent, canEdit, onEdit, onDelete, onDuplicate, onToggle, onTalk }) {
  const accent = accentOf(agent.accent);
  const system = !agent.ownerId;
  return (
    <article className={`card flex flex-col gap-3 p-5 ${agent.enabled === false ? 'opacity-60' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${accent.soft} ${accent.ring} ${accent.text}`}>
            <Mic className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="tamil truncate text-sm font-semibold text-white">{agent.name}</h3>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone={system ? 'blue' : 'green'}>{system ? 'System' : 'Mine'}</Badge>
              <Badge tone="slate">{languageLabel(agent.language)}</Badge>
              <Badge tone="slate">{agent.voice}</Badge>
              {agent.enabled === false && <Badge tone="amber">Disabled</Badge>}
            </div>
          </div>
        </div>
      </div>
      <p className="tamil line-clamp-2 text-sm text-slate-400">{agent.description || agent.instructions}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {onTalk && agent.enabled !== false && <Button size="sm" icon={Mic} onClick={() => onTalk(agent)}>Talk</Button>}
        {canEdit ? (
          <>
            <Button size="sm" variant="secondary" icon={Pencil} onClick={() => onEdit(agent)}>Edit</Button>
            <Button size="sm" variant="ghost" onClick={() => onToggle(agent)}>{agent.enabled === false ? 'Enable' : 'Disable'}</Button>
            <Button size="sm" variant="outlineDanger" icon={Trash2} onClick={() => onDelete(agent)} aria-label={`Delete ${agent.name}`} />
          </>
        ) : (
          <>
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => onDuplicate(agent)}>Customise a copy</Button>
            <span className="flex items-center gap-1 text-[11px] text-slate-500"><Lock className="h-3 w-3" /> Managed by admin</span>
          </>
        )}
      </div>
    </article>
  );
}

/** Shared by the user page (scope = own agents) and the admin tab (scope = system agents). */
export function AgentManager({ ownerId, scope }) {
  const { agents, loading, error } = useAgents();
  const { isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [editor, setEditor] = useState({ open: false, agent: null, template: null });
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  const mine = agents.filter((agent) => (scope === 'system' ? !agent.ownerId && !agent.builtin : agent.ownerId === ownerId));
  // Read-only agents: built-in defaults (admin scope) or every system agent (user scope).
  const others = scope === 'user' ? agents.filter((agent) => !agent.ownerId) : agents.filter((agent) => agent.builtin);

  const toggle = async (agent) => {
    try {
      await setAgentEnabled(agent.id, agent.enabled === false);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const confirmDelete = async () => {
    setBusy(true);
    try {
      await deleteAgent(toDelete.id);
      toast.success('Agent deleted.');
      setToDelete(null);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const talk = (agent) => navigate(`/voice?agent=${agent.id}`);

  return (
    <div className="space-y-8">
      <ErrorNotice message={error} />
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{scope === 'system' ? 'System agents' : 'My agents'}</h2>
          <Button size="sm" icon={Plus} onClick={() => setEditor({ open: true, agent: null, template: null })}>New agent</Button>
        </div>
        {loading ? (
          <Spinner label="Loading agents" />
        ) : mine.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={Mic}
              title="No agents yet"
              description="Create an agent with its own personality, voice and instructions."
              action={<Button icon={Plus} onClick={() => setEditor({ open: true, agent: null, template: null })}>Create your first agent</Button>}
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                canEdit
                onTalk={talk}
                onEdit={(item) => setEditor({ open: true, agent: item, template: null })}
                onDelete={setToDelete}
                onToggle={toggle}
              />
            ))}
          </div>
        )}
      </section>

      {others.length > 0 && (
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-400">Built-in agents</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {others.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                canEdit={false}
                onTalk={talk}
                onDuplicate={(item) => setEditor({ open: true, agent: null, template: item })}
              />
            ))}
          </div>
        </section>
      )}

      {editor.open && (
        <AgentEditor
          agent={editor.agent}
          template={editor.template}
          ownerId={scope === 'system' && isAdmin ? null : ownerId}
          onClose={() => setEditor({ open: false, agent: null, template: null })}
        />
      )}

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete agent?"
        message={`"${toDelete?.name}" will be permanently deleted. Existing conversations are kept.`}
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

export default function AgentsPage() {
  const { user } = useAuth();
  return (
    <div>
      <PageHeader title="AI agents" description="Configure personalities, instructions, voices and languages." />
      <AgentManager ownerId={user.uid} scope="user" />
    </div>
  );
}
