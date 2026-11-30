import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Clock, MessageSquare, Mic, ShieldCheck, ShieldOff, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { AgentManager } from './AgentsPage.jsx';
import { BarChart } from '../components/charts/Charts.jsx';
import { Avatar, Badge, ConfirmDialog, EmptyState, ErrorNotice, PageHeader, Spinner, StatCard } from '../components/ui/Feedback.jsx';
import { Button } from '../components/ui/Button.jsx';
import { appSettings } from '../config/firebase.js';
import { setUserAdmin, setUserDisabled, subscribeAuditLogs, subscribeUsers, countDocuments } from '../services/adminService.js';
import { subscribeUsageSince } from '../services/usageService.js';
import { subscribeAllConversations } from '../services/conversationService.js';
import { buildOverview } from '../lib/analytics.js';
import { formatDateTime, formatDuration, formatMinutes, formatNumber, lastDayKeys } from '../lib/format.js';
import { friendlyError } from '../lib/errors.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'agents', label: 'Agents' },
  { id: 'audit', label: 'Audit log' },
];

function useStream(subscribe, deps) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => {
    const unsubscribe = subscribe(
      (data) => setState({ data, error: '' }),
      (err) => setState({ data: null, error: friendlyError(err, 'Could not load data.') }),
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

function Overview() {
  const tz = appSettings.usageTimeZone;
  const days = useMemo(() => lastDayKeys(30, tz), [tz]);
  const usage = useStream((ok, fail) => subscribeUsageSince(days[0], ok, fail), [days]);
  const [counts, setCounts] = useState(null);
  const [countError, setCountError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([countDocuments('users'), countDocuments('conversations')])
      .then(([users, conversations]) => !cancelled && setCounts({ users, conversations }))
      .catch((err) => !cancelled && setCountError(friendlyError(err, 'Could not load totals.')));
    return () => {
      cancelled = true;
    };
  }, []);

  const view = useMemo(() => {
    if (!usage.data) return null;
    const overview = buildOverview(usage.data, days);
    return { ...overview, minutes: overview.minutes.slice(-14), activeUsers: overview.activeUsers.slice(-14) };
  }, [usage.data, days]);

  if (usage.error || countError) return <ErrorNotice message={usage.error || countError} />;
  if (!view || !counts) return <Spinner label="Loading analytics" />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Users} label="Total users" value={formatNumber(counts.users)} />
        <StatCard icon={MessageSquare} label="Conversations" value={formatNumber(counts.conversations)} tone="cyan" />
        <StatCard icon={Clock} label="Voice time (30 days)" value={formatMinutes(view.window.voiceSeconds)} tone="violet" />
        <StatCard icon={Activity} label="Text messages (30 days)" value={formatNumber(view.window.textMessages)} tone="emerald" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Voice, last 7 days" value={formatMinutes(view.week.voiceSeconds)} />
        <StatCard label="Voice sessions, 7 days" value={formatNumber(view.week.sessions)} />
        <StatCard label="Text messages, 7 days" value={formatNumber(view.week.textMessages)} />
        <StatCard label="Tokens, 7 days" value={formatNumber(view.week.tokens)} hint="Estimated for voice" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-white">Voice minutes per day</h2>
          <BarChart data={view.minutes} unit=" min" formatValue={(v) => v.toFixed(1)} />
        </section>
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-white">Active users per day</h2>
          <BarChart data={view.activeUsers} color="#22d3ee" />
        </section>
      </div>
    </div>
  );
}

function UsersTab() {
  const { user: me } = useAuth();
  const toast = useToast();
  const { data: users, error } = useStream((ok, fail) => subscribeUsers(ok, fail), []);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (users || []).filter((u) => !term || `${u.displayName} ${u.email}`.toLowerCase().includes(term));
  }, [users, search]);

  const run = async () => {
    setBusy(true);
    try {
      if (pending.type === 'admin') await setUserAdmin(pending.user.id, pending.value);
      else await setUserDisabled(pending.user.id, pending.value);
      toast.success('User updated.');
      setPending(null);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorNotice message={error} />;
  if (!users) return <Spinner label="Loading users" />;

  return (
    <div className="space-y-4">
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users" aria-label="Search users" className="input max-w-sm" />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-white/[0.07] text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Joined</th>
              <th className="px-4 py-3">Last active</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {visible.map((u) => {
              const self = u.id === me.uid;
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={u.displayName} src={u.photoURL} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{u.displayName}</p>
                        <p className="truncate text-xs text-slate-500">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">{u.role === 'admin' ? <Badge tone="blue">Admin</Badge> : <Badge tone="slate">User</Badge>}</td>
                  <td className="px-4 py-3">{u.disabled ? <Badge tone="red">Disabled</Badge> : <Badge tone="green">Active</Badge>}</td>
                  <td className="px-4 py-3 text-slate-400">{formatDateTime(u.createdAt)}</td>
                  <td className="px-4 py-3 text-slate-400">{formatDateTime(u.lastLoginAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" disabled={self} icon={u.role === 'admin' ? ShieldOff : ShieldCheck} onClick={() => setPending({ type: 'admin', user: u, value: u.role !== 'admin' })}>
                        {u.role === 'admin' ? 'Revoke admin' : 'Make admin'}
                      </Button>
                      <Button size="sm" variant={u.disabled ? 'secondary' : 'outlineDanger'} disabled={self} onClick={() => setPending({ type: 'disabled', user: u, value: !u.disabled })}>
                        {u.disabled ? 'Enable' : 'Disable'}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && <EmptyState icon={Users} title="No users found" />}
      </div>

      <ConfirmDialog
        open={Boolean(pending)}
        title="Confirm change"
        message={
          pending
            ? pending.type === 'admin'
              ? `${pending.value ? 'Grant' : 'Revoke'} administrator access for ${pending.user.email}? They must sign in again for it to take effect.`
              : `${pending.value ? 'Disable' : 'Re-enable'} the account for ${pending.user.email}?`
            : ''
        }
        confirmLabel="Confirm"
        danger={pending?.type === 'disabled' && pending?.value}
        loading={busy}
        onConfirm={run}
        onClose={() => setPending(null)}
      />
    </div>
  );
}

function ConversationsTab() {
  const { data: conversations, error } = useStream((ok, fail) => subscribeAllConversations(ok, fail, 100), []);
  if (error) return <ErrorNotice message={error} />;
  if (!conversations) return <Spinner label="Loading conversations" />;

  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-white/[0.07] text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Conversation</th>
            <th className="px-4 py-3">User</th>
            <th className="px-4 py-3">Agent</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Duration</th>
            <th className="px-4 py-3">Messages</th>
            <th className="px-4 py-3">Updated</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {conversations.map((c) => (
            <tr key={c.id} className="hover:bg-white/[0.03]">
              <td className="tamil max-w-[16rem] truncate px-4 py-3"><Link to={`/history/${c.id}`} className="font-medium text-brand-300 hover:text-brand-200">{c.title}</Link></td>
              <td className="px-4 py-3 text-slate-400">{c.ownerEmail || c.ownerId}</td>
              <td className="px-4 py-3 text-slate-300">{c.agentName}</td>
              <td className="px-4 py-3">{c.mode === 'voice' ? <Badge tone="blue"><Mic className="h-3 w-3" /> Voice</Badge> : <Badge tone="slate">Text</Badge>}</td>
              <td className="px-4 py-3 text-slate-400">{c.mode === 'voice' ? formatDuration(c.durationSeconds) : '-'}</td>
              <td className="px-4 py-3 text-slate-400">{formatNumber(c.messageCount)}</td>
              <td className="px-4 py-3 text-slate-400">{formatDateTime(c.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {conversations.length === 0 && <EmptyState icon={MessageSquare} title="No conversations yet" />}
    </div>
  );
}

function AuditTab() {
  const { data: logs, error } = useStream((ok, fail) => subscribeAuditLogs(ok, fail), []);
  if (error) return <ErrorNotice message={error} />;
  if (!logs) return <Spinner label="Loading audit log" />;
  return (
    <div className="card divide-y divide-white/[0.05]">
      {logs.length === 0 && <EmptyState title="No admin actions recorded" />}
      {logs.map((log) => (
        <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <span className="text-slate-200">{log.action.replaceAll('_', ' ')}</span>
          <span className="text-xs text-slate-500">target {log.targetUid} · by {log.actorUid} · {formatDateTime(log.createdAt)}</span>
        </div>
      ))}
    </div>
  );
}

export default function AdminPage() {
  const [tab, setTab] = useState('overview');
  return (
    <div>
      <PageHeader title="Admin dashboard" description="Usage analytics, users, conversations and system agents." />
      <div className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-white/10 bg-navy-900/60 p-1" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition ${tab === item.id ? 'bg-brand-500/20 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'users' && <UsersTab />}
      {tab === 'conversations' && <ConversationsTab />}
      {tab === 'agents' && <AgentManager ownerId={null} scope="system" />}
      {tab === 'audit' && <AuditTab />}
    </div>
  );
}
