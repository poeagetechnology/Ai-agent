import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { subscribeAgents } from '../services/agentService.js';
import { useAuth } from './AuthContext.jsx';
import { friendlyError } from '../lib/errors.js';
import { DEFAULT_AGENTS } from '../lib/defaultAgents.js';

const AgentsContext = createContext(null);

export function AgentsProvider({ children }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!uid) return undefined;
    return subscribeAgents(
      uid,
      (items) => {
        setAgents(items);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(friendlyError(err, 'Could not load agents.'));
        setLoading(false);
      },
    );
  }, [uid]);

  const value = useMemo(() => {
    // Bundled defaults fill in for system agents that were never seeded into Firestore (free/Spark mode).
    const known = new Set(agents.map((agent) => agent.id));
    const all = [...agents, ...DEFAULT_AGENTS.filter((agent) => !known.has(agent.id))].sort((a, b) => a.name.localeCompare(b.name));
    const enabled = all.filter((agent) => agent.enabled !== false);
    return {
      agents: all,
      activeAgents: enabled,
      // Built-in general assistant first, otherwise the first enabled agent.
      fallbackAgentId: (enabled.find((agent) => agent.id === 'poeage-assistant') || enabled[0])?.id || '',
      loading,
      error,
      getAgent: (id) => all.find((agent) => agent.id === id) || null,
    };
  }, [agents, loading, error]);

  return <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>;
}

export function useAgents() {
  const context = useContext(AgentsContext);
  if (!context) throw new Error('useAgents must be used inside AgentsProvider');
  return context;
}
