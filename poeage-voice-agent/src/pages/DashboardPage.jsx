import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, MessageSquare, Mic, Phone, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgents } from '../context/AgentsContext.jsx';
import { BarChart, ProgressRing } from '../components/charts/Charts.jsx';
import { AgentSelector } from '../components/voice/AgentSelector.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge, EmptyState, ErrorNotice, PageHeader, Spinner, StatCard } from '../components/ui/Feedback.jsx';
import { appSettings } from '../config/firebase.js';
import { subscribeMyUsage } from '../services/usageService.js';
import { subscribeConversations } from '../services/conversationService.js';
import { dayKey, formatDuration, formatMinutes, formatNumber, formatRelative, lastDayKeys } from '../lib/format.js';
import { friendlyError } from '../lib/errors.js';

export function ConversationRow({ conversation, to }) {
  const voice = conversation.mode === 'voice';
  const Icon = voice ? Mic : MessageSquare;
  return (
    <Link to={to} className="flex items-center gap-3 rounded-xl px-3 py-3 transition hover:bg-white/5">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${voice ? 'bg-brand-500/15 text-brand-300' : 'bg-cyan-400/15 text-cyan-300'}`}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="tamil truncate text-sm font-medium text-white">{conversation.title}</p>
        <p className="tamil truncate text-xs text-slate-500">{conversation.lastMessagePreview || conversation.agentName}</p>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-xs text-slate-400">{conversation.agentName}</p>
        <p className="text-[11px] text-slate-600">{formatRelative(conversation.updatedAt)}</p>
      </div>
      {voice && <Badge tone="slate">{formatDuration(conversation.durationSeconds)}</Badge>}
    </Link>
  );
}

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const { activeAgents, fallbackAgentId, loading: agentsLoading } = useAgents();
  const navigate = useNavigate();
  const [usage, setUsage] = useState(null);
  const [conversations, setConversations] = useState(null);
  const [error, setError] = useState('');
  const [agentChoice, setAgentChoice] = useState(null);

  useEffect(() => {
    const onError = (err) => setError(friendlyError(err, 'Could not load your usage.'));
    const unsubUsage = subscribeMyUsage(user.uid, 30, setUsage, onError);
    const unsubConversations = subscribeConversations(user.uid, setConversations, onError, 6);
    return () => {
      unsubUsage();
      unsubConversations();
    };
  }, [user.uid]);

  const tz = appSettings.usageTimeZone;
  const stats = useMemo(() => {
    if (!usage) return null;
    const byDay = new Map(usage.map((row) => [row.date, row]));
    const days = lastDayKeys(14, tz);
    const chart = days.map((day) => ({ label: day, short: day.slice(5), value: Math.round((byDay.get(day)?.voiceSeconds || 0) / 6) / 10 }));
    const week = days.slice(-7).map((day) => byDay.get(day) || {});
    const sum = (field) => week.reduce((total, row) => total + (row[field] || 0), 0);
    return {
      chart,
      todaySeconds: byDay.get(dayKey(new Date(), tz))?.voiceSeconds || 0,
      weekSeconds: sum('voiceSeconds'),
      weekSessions: sum('voiceSessions'),
      weekText: sum('textMessages'),
      monthTokens: usage.reduce((total, row) => total + (row.inputTokens || 0) + (row.outputTokens || 0), 0),
    };
  }, [usage, tz]);

  const limitSeconds = appSettings.dailyVoiceLimitMinutes * 60;
  const agentId = [agentChoice, profile?.preferences?.defaultAgentId].find((id) => id && activeAgents.some((a) => a.id === id)) || fallbackAgentId;
  const firstName = (profile?.displayName || user.displayName || 'there').split(' ')[0];

  if (!stats || !conversations || agentsLoading) {
    return error ? <ErrorNotice message={error} /> : <Spinner label="Loading dashboard" />;
  }

  return (
    <div>
      <PageHeader title={`Hello, ${firstName}`} description="Here is your voice activity at a glance." />
      <ErrorNotice message={error} className="mb-4" />

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="card flex items-center gap-5 p-5 sm:p-6">
          <ProgressRing value={stats.todaySeconds} max={limitSeconds} label={formatMinutes(stats.todaySeconds)} sublabel={`of ${appSettings.dailyVoiceLimitMinutes} min`} />
          <div>
            <h2 className="text-sm font-semibold text-white">Today&apos;s voice time</h2>
            <p className="mt-1 text-xs text-slate-400">{formatMinutes(Math.max(0, limitSeconds - stats.todaySeconds))} remaining. Resets daily.</p>
          </div>
        </section>

        <section className="card p-5 sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-400" />
            <h2 className="text-sm font-semibold text-white">Quick start</h2>
          </div>
          {activeAgents.length === 0 ? (
            <p className="text-sm text-slate-400">No agents are available yet. <Link to="/agents" className="text-brand-400">Create one</Link>.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <AgentSelector agents={activeAgents} value={agentId} onChange={setAgentChoice} />
              <div className="flex gap-2">
                <Button icon={Mic} onClick={() => navigate(`/voice?agent=${agentId}`)}>Talk</Button>
                <Button variant="secondary" icon={MessageSquare} onClick={() => navigate('/chat')}>Chat</Button>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Clock} label="Voice (7 days)" value={formatMinutes(stats.weekSeconds)} />
        <StatCard icon={Phone} label="Sessions (7 days)" value={formatNumber(stats.weekSessions)} tone="cyan" />
        <StatCard icon={MessageSquare} label="Text messages (7 days)" value={formatNumber(stats.weekText)} tone="violet" />
        <StatCard icon={Sparkles} label="Tokens (30 days)" value={formatNumber(stats.monthTokens)} tone="emerald" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <h2 className="mb-4 text-sm font-semibold text-white">Voice minutes, last 14 days</h2>
          <BarChart data={stats.chart} unit=" min" formatValue={(v) => v.toFixed(1)} />
        </section>

        <section className="card p-3 sm:p-4 lg:col-span-3">
          <div className="flex items-center justify-between px-2 pb-2">
            <h2 className="text-sm font-semibold text-white">Recent conversations</h2>
            <Link to="/history" className="text-xs font-medium text-brand-400 hover:text-brand-300">View all</Link>
          </div>
          {conversations.length === 0 ? (
            <EmptyState icon={Mic} title="No conversations yet" description="Start a voice session or send a message to see it here." />
          ) : (
            conversations.map((conversation) => (
              <ConversationRow key={conversation.id} conversation={conversation} to={`/history/${conversation.id}`} />
            ))
          )}
        </section>
      </div>
    </div>
  );
}
