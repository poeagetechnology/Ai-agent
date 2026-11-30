import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { History, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { ConversationRow } from './DashboardPage.jsx';
import { EmptyState, ErrorNotice, PageHeader, Spinner } from '../components/ui/Feedback.jsx';
import { subscribeConversations } from '../services/conversationService.js';
import { friendlyError } from '../lib/errors.js';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'voice', label: 'Voice' },
  { id: 'text', label: 'Text' },
];

export default function HistoryPage() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(
    () => subscribeConversations(user.uid, setConversations, (err) => setError(friendlyError(err, 'Could not load history.')), 200),
    [user.uid],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (conversations || []).filter(
      (item) =>
        (filter === 'all' || item.mode === filter) &&
        (!term || `${item.title} ${item.agentName} ${item.lastMessagePreview}`.toLowerCase().includes(term)),
    );
  }, [conversations, filter, search]);

  return (
    <div>
      <PageHeader title="Conversation history" description="Every voice and text conversation, saved to your account." />
      <ErrorNotice message={error} className="mb-4" />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="input pl-9"
          />
        </div>
        <div className="flex gap-1 rounded-xl border border-white/10 bg-navy-900/60 p-1" role="tablist" aria-label="Filter by type">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${filter === item.id ? 'bg-brand-500/20 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card p-2 sm:p-3">
        {!conversations && !error ? (
          <Spinner label="Loading conversations" />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={History}
            title={conversations?.length ? 'No matching conversations' : 'No conversations yet'}
            description={conversations?.length ? 'Try a different search or filter.' : 'Your conversations will be saved here automatically.'}
            action={!conversations?.length && <Link to="/voice" className="text-sm font-medium text-brand-400">Start a voice session</Link>}
          />
        ) : (
          visible.map((conversation) => <ConversationRow key={conversation.id} conversation={conversation} to={`/history/${conversation.id}`} />)
        )}
      </div>
    </div>
  );
}
