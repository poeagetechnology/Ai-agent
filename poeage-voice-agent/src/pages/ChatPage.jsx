import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MessageSquarePlus, Mic, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgents } from '../context/AgentsContext.jsx';
import { AgentSelector } from '../components/voice/AgentSelector.jsx';
import { TranscriptPanel } from '../components/voice/TranscriptPanel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { SelectInput } from '../components/ui/Fields.jsx';
import { ErrorNotice, PageHeader, Spinner } from '../components/ui/Feedback.jsx';
import { LANGUAGE_CHOICES } from '../lib/constants.js';
import { friendlyError } from '../lib/errors.js';
import { GeminiError } from '../lib/gemini.js';
import { sendFreeMessage } from '../lib/freeChat.js';
import { appSettings } from '../config/firebase.js';
import { useFreeSettings } from '../hooks/useFreeSettings.js';
import { GeminiKeyForm } from '../components/voice/GeminiKeyForm.jsx';
import { EngineSwitch } from '../components/voice/EngineSwitch.jsx';
import { sendTextMessage, subscribeConversation, subscribeMessages } from '../services/conversationService.js';

const MAX_CHARS = 4000;

export default function ChatPage() {
  const { user, profile } = useAuth();
  const { activeAgents, fallbackAgentId, getAgent, loading: agentsLoading } = useAgents();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const conversationId = params.get('c');

  const [agentChoice, setAgentChoice] = useState(null);
  const [languageChoice, setLanguageChoice] = useState(null);
  const [conversation, setConversation] = useState(null);
  const [stored, setStored] = useState({ id: null, messages: [] });
  const [text, setText] = useState('');
  const [pending, setPending] = useState(null);
  const [streaming, setStreaming] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!conversationId) return undefined;
    const unsubConversation = subscribeConversation(conversationId, setConversation, () => setError('Could not open that conversation.'));
    const unsubMessages = subscribeMessages(
      conversationId,
      (messages) => setStored({ id: conversationId, messages }),
      () => setError('Could not load messages.'),
    );
    return () => {
      unsubConversation();
      unsubMessages();
    };
  }, [conversationId]);

  const prefs = profile?.preferences || {};
  const existing = conversationId && conversation?.id === conversationId ? conversation : null;

  const agentId = useMemo(() => {
    if (existing) return existing.agentId;
    const candidates = [agentChoice, prefs.defaultAgentId];
    return candidates.find((id) => id && activeAgents.some((agent) => agent.id === id)) || fallbackAgentId;
  }, [existing, agentChoice, prefs.defaultAgentId, activeAgents, fallbackAgentId]);

  const language = languageChoice ?? prefs.language ?? 'default';
  const [engineChoice, setEngineChoice] = useState(null);
  const free = useFreeSettings();
  // An existing conversation keeps the engine it was created with.
  const engine = existing
    ? existing.engine === 'free'
      ? 'free'
      : 'openai'
    : appSettings.openaiEnabled && (engineChoice ?? (prefs.engine === 'openai' ? 'openai' : 'free')) === 'openai'
      ? 'openai'
      : 'free';
  const missingKey = engine === 'free' && !free.geminiKey.trim();

  const messages = useMemo(() => {
    const base = conversationId && stored.id === conversationId ? stored.messages : [];
    const extra = [];
    if (pending) extra.push({ id: 'pending-user', role: 'user', text: pending, status: 'final' });
    if (streaming) extra.push({ id: 'streaming-assistant', role: 'assistant', text: streaming, status: 'streaming' });
    return extra.length ? [...base, ...extra] : base;
  }, [conversationId, stored, pending, streaming]);

  const submit = async (event) => {
    event?.preventDefault();
    const content = text.trim();
    if (!content || sending || !agentId) return;
    setSending(true);
    setError('');
    setPending(content);
    setText('');
    try {
      const lang = language === 'default' ? undefined : language;
      let nextId;
      if (engine === 'free') {
        const result = await sendFreeMessage({
          uid: user.uid,
          email: user.email,
          userName: profile?.displayName || user.displayName,
          agent: getAgent(agentId),
          language: lang,
          conversationId: conversationId || null,
          history: conversationId && stored.id === conversationId ? stored.messages : [],
          text: content,
          onToken: (reply) => setStreaming(reply),
        });
        nextId = result.conversationId;
      } else {
        const result = await sendTextMessage({ conversationId: conversationId || undefined, agentId, text: content, language: lang });
        nextId = result.conversationId;
      }
      if (!conversationId) navigate(`/chat?c=${nextId}`, { replace: true });
    } catch (err) {
      setText(content);
      setError(err instanceof GeminiError ? err.message : friendlyError(err, 'The message could not be sent.'));
    } finally {
      setPending(null);
      setStreaming('');
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  if (agentsLoading) return <Spinner label="Loading chat" />;
  if (conversationId && existing && existing.mode !== 'text') {
    return (
      <ErrorNotice message="This is a voice conversation. Open it from History to read the transcript." />
    );
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col">
      <PageHeader
        title={existing?.title || 'Text chat'}
        description="Prefer typing, or in a quiet place? Chat with the same agents in text."
        actions={
          <>
            {appSettings.openaiEnabled && !existing && <EngineSwitch value={engine} onChange={setEngineChoice} disabled={sending} />}
            <Link to={`/voice?agent=${agentId}`} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-white/10">
              <Mic className="h-4 w-4" /> Switch to voice
            </Link>
            {conversationId && (
              <Button variant="secondary" icon={MessageSquarePlus} onClick={() => navigate('/chat')}>New chat</Button>
            )}
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-[2fr_1fr]">
        <AgentSelector agents={activeAgents} value={agentId} onChange={setAgentChoice} disabled={Boolean(existing)} />
        <SelectInput
          label="Language"
          value={language}
          onChange={(event) => setLanguageChoice(event.target.value)}
          options={LANGUAGE_CHOICES.map((item) => ({ value: item.id, label: item.label }))}
        />
      </div>

      {missingKey && (
        <div className="mb-4 rounded-xl border border-brand-500/30 bg-brand-500/10 p-4">
          <h2 className="text-sm font-semibold text-white">One-time setup: add your free Gemini key</h2>
          <p className="mb-4 mt-1 text-xs text-slate-300">Replies come from Google&apos;s Gemini free tier. Create a key in about a minute, no payment needed.</p>
          <GeminiKeyForm compact />
        </div>
      )}

      <TranscriptPanel
        messages={messages}
        typing={sending && !streaming}
        emptyText={`Say hello to ${getAgent(agentId)?.name || 'your agent'} to begin.`}
        className="h-[55vh] min-h-72"
      />

      <ErrorNotice message={error} className="mt-3" />

      <form onSubmit={submit} className="mt-3 flex items-end gap-2">
        <textarea
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, MAX_CHARS))}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder="Type in English or தமிழ்… (Enter to send, Shift+Enter for a new line)"
          aria-label="Message"
          disabled={sending}
          className="input tamil max-h-40 min-h-[3rem] flex-1 resize-y"
        />
        <Button type="submit" icon={Send} loading={sending} disabled={!text.trim() || !agentId || missingKey} className="h-12">
          <span className="hidden sm:inline">Send</span>
        </Button>
      </form>
      <p className="mt-1 text-right text-[11px] text-slate-600">{text.length}/{MAX_CHARS}</p>
    </div>
  );
}
