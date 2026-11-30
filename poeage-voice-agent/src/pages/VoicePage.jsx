import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, History, Hand, Mic, MicOff, PhoneOff, Timer, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgents } from '../context/AgentsContext.jsx';
import { useRealtimeVoice } from '../hooks/useRealtimeVoice.js';
import { useFreeVoice } from '../hooks/useFreeVoice.js';
import { useFreeSettings } from '../hooks/useFreeSettings.js';
import { Waveform } from '../components/voice/Waveform.jsx';
import { MicButton } from '../components/voice/MicButton.jsx';
import { TranscriptPanel } from '../components/voice/TranscriptPanel.jsx';
import { AgentSelector } from '../components/voice/AgentSelector.jsx';
import { GeminiKeyForm } from '../components/voice/GeminiKeyForm.jsx';
import { EngineSwitch } from '../components/voice/EngineSwitch.jsx';
import { Badge, ErrorNotice, PageHeader, Spinner } from '../components/ui/Feedback.jsx';
import { Button, IconButton } from '../components/ui/Button.jsx';
import { SelectInput, Toggle } from '../components/ui/Fields.jsx';
import { appSettings } from '../config/firebase.js';
import { LANGUAGE_CHOICES } from '../lib/constants.js';
import { formatDuration } from '../lib/format.js';
import { saveFreeSettings } from '../lib/freeSettings.js';
import { speechSupport } from '../lib/speech.js';
import { getConversation, getMessages } from '../services/conversationService.js';

const STATUS_LABEL = {
  idle: 'Tap the microphone to start',
  'requesting-mic': 'Waiting for microphone permission…',
  connecting: 'Connecting securely…',
  live: 'Listening',
  reconnecting: 'Connection lost. Reconnecting…',
  ending: 'Saving conversation…',
  ended: 'Conversation ended',
  error: 'Something went wrong',
};

const SPEAK_LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'ta', label: 'தமிழ் (Tamil)' },
];

function StatusBadge({ status, speaking, muted, phase }) {
  if (status === 'live') {
    if (muted) return <Badge tone="amber">Microphone muted</Badge>;
    if (speaking === 'assistant') return <Badge tone="blue">Assistant speaking</Badge>;
    if (phase === 'thinking') return <Badge tone="blue">Thinking…</Badge>;
    if (speaking === 'user') return <Badge tone="green">Hearing you</Badge>;
    return <Badge tone="green">Live</Badge>;
  }
  if (status === 'reconnecting') return <Badge tone="amber"><WifiOff className="h-3 w-3" /> Reconnecting</Badge>;
  if (['requesting-mic', 'connecting', 'ending'].includes(status)) return <Badge tone="blue">Working</Badge>;
  if (status === 'error') return <Badge tone="red">Error</Badge>;
  return <Badge tone="slate">{status === 'ended' ? 'Ended' : 'Ready'}</Badge>;
}

export default function VoicePage() {
  const { user, profile } = useAuth();
  const { activeAgents, fallbackAgentId, getAgent, loading: agentsLoading, error: agentsError } = useAgents();
  const [params] = useSearchParams();
  const resumeId = params.get('resume');
  const navigate = useNavigate();
  const free = useFreeSettings();

  const openaiVoice = useRealtimeVoice({ uid: user.uid });
  const freeVoice = useFreeVoice({ uid: user.uid, email: user.email, userName: profile?.displayName || user.displayName });

  const prefs = profile?.preferences || {};
  const [engineChoice, setEngineChoice] = useState(null);
  const engine = appSettings.openaiEnabled && (engineChoice ?? (prefs.engine === 'openai' ? 'openai' : 'free')) === 'openai' ? 'openai' : 'free';
  const voice = engine === 'free' ? freeVoice : openaiVoice;

  const [agentChoice, setAgentChoice] = useState(null);
  const [languageChoice, setLanguageChoice] = useState(null);
  const [speakChoice, setSpeakChoice] = useState(null);
  const [resumeState, setResumeState] = useState({ id: null, conversation: null, messages: [], error: null });

  useEffect(() => {
    if (!resumeId || !appSettings.openaiEnabled) return undefined;
    let cancelled = false;
    Promise.all([getConversation(resumeId), getMessages(resumeId)])
      .then(([conversation, messages]) => {
        if (cancelled) return;
        if (!conversation || conversation.mode !== 'voice') {
          setResumeState({ id: resumeId, conversation: null, messages: [], error: 'That voice conversation could not be resumed.' });
        } else {
          setEngineChoice('openai');
          setResumeState({ id: resumeId, conversation, messages, error: null });
        }
      })
      .catch(() => !cancelled && setResumeState({ id: resumeId, conversation: null, messages: [], error: 'Could not load that conversation.' }));
    return () => {
      cancelled = true;
    };
  }, [resumeId]);

  const resuming = resumeId && resumeState.id === resumeId ? resumeState : null;
  const resumeLoading = Boolean(resumeId) && appSettings.openaiEnabled && !resuming;

  const agentId = useMemo(() => {
    if (resuming?.conversation) return resuming.conversation.agentId;
    const candidates = [agentChoice, params.get('agent'), prefs.defaultAgentId];
    const found = candidates.find((id) => id && activeAgents.some((agent) => agent.id === id));
    return found || fallbackAgentId;
  }, [resuming, agentChoice, params, prefs.defaultAgentId, activeAgents, fallbackAgentId]);

  const language = languageChoice ?? prefs.language ?? 'default';
  const agent = getAgent(agentId);
  const effectiveLanguage = language === 'default' ? agent?.language || 'auto' : language;
  const speakLanguage = speakChoice ?? (effectiveLanguage === 'ta' ? 'ta' : 'en');
  const live = ['live', 'reconnecting'].includes(voice.status);
  const lockSettings = voice.isActive || Boolean(resuming?.conversation);
  const support = speechSupport();
  const missingKey = engine === 'free' && !free.geminiKey.trim();
  const unsupported = engine === 'free' && (!support.recognition || !support.synthesis);

  const start = () => {
    if (engine === 'free') {
      return freeVoice.start({
        agent,
        language: language === 'default' ? undefined : language,
        speakLanguage,
        autoGreeting: prefs.autoGreeting !== false,
        bargeIn: free.allowBargeIn,
      });
    }
    return openaiVoice.start({
      agentId,
      language: language === 'default' ? undefined : language,
      autoGreeting: prefs.autoGreeting !== false,
      resumeConversationId: resuming?.conversation ? resuming.id : null,
      initialMessages: resuming?.conversation ? resuming.messages : [],
    });
  };

  const showTranscript = prefs.showTranscript !== false;

  if (agentsLoading || resumeLoading) return <Spinner label="Loading voice studio" />;

  const statusText =
    voice.status === 'live' && voice.speaking === 'assistant'
      ? `${agent?.name || 'Assistant'} is speaking`
      : voice.status === 'live' && voice.phase === 'thinking'
        ? 'Thinking…'
        : voice.status === 'live' && voice.speaking === 'user'
          ? 'Listening to you…'
          : STATUS_LABEL[voice.status];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Voice studio"
        description="Speak naturally in Tamil or English. Interrupt any time."
        actions={
          <>
            {appSettings.openaiEnabled && <EngineSwitch value={engine} onChange={setEngineChoice} disabled={lockSettings} />}
            <StatusBadge status={voice.status} speaking={voice.speaking} muted={voice.muted} phase={voice.phase} />
          </>
        }
      />

      <ErrorNotice message={agentsError || resuming?.error} />

      <div className={`grid gap-5 ${showTranscript ? 'lg:grid-cols-5' : ''}`}>
        <section className={`card flex flex-col gap-6 p-5 sm:p-6 ${showTranscript ? 'lg:col-span-3' : ''}`}>
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <AgentSelector agents={activeAgents} value={agentId} onChange={setAgentChoice} disabled={lockSettings} />
            <SelectInput
              label="Replies in"
              value={language}
              disabled={lockSettings}
              onChange={(event) => setLanguageChoice(event.target.value)}
              options={LANGUAGE_CHOICES.map((item) => ({ value: item.id, label: item.label }))}
            />
          </div>

          {engine === 'free' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectInput
                label="I will speak"
                hint="Browser speech recognition understands one language at a time."
                value={speakLanguage}
                disabled={voice.isActive}
                onChange={(event) => setSpeakChoice(event.target.value)}
                options={SPEAK_LANGUAGES}
              />
              <div className="flex items-end">
                <Toggle
                  label="Interrupt by speaking"
                  description="Use headphones to avoid echo."
                  checked={free.allowBargeIn}
                  disabled={voice.isActive}
                  onChange={(value) => saveFreeSettings({ allowBargeIn: value })}
                />
              </div>
            </div>
          )}

          {unsupported && (
            <ErrorNotice message="This browser does not support free voice (speech recognition). Use Google Chrome, Microsoft Edge or Safari, or switch to Text chat." />
          )}

          {missingKey ? (
            <div className="rounded-xl border border-brand-500/30 bg-brand-500/10 p-4">
              <h2 className="text-sm font-semibold text-white">One-time setup: add your free Gemini key</h2>
              <p className="mb-4 mt-1 text-xs text-slate-300">The free voice agent uses Google&apos;s Gemini free tier for replies. Create a key in about a minute, no payment needed.</p>
              <GeminiKeyForm compact />
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center gap-2">
                <MicButton
                  status={voice.status}
                  speaking={voice.speaking}
                  userAnalyser={voice.analysers.user}
                  assistantAnalyser={voice.analysers.assistant}
                  onStart={start}
                  onStop={() => voice.stop('user')}
                  disabled={!agentId || voice.status === 'ending' || unsupported}
                />
                <p className="text-center text-sm font-medium text-white" aria-live="polite">{statusText}</p>
                {live && (
                  <p className="flex items-center gap-2 text-xs text-slate-400">
                    <Timer className="h-3.5 w-3.5" />
                    {formatDuration(voice.elapsed)}
                    {voice.remaining !== null && voice.remaining < 120 && <span className="text-amber-300">· {formatDuration(voice.remaining)} left</span>}
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.07] bg-navy-900/60 p-3">
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">You</p>
                  <Waveform analyser={voice.analysers.user} active={live && !voice.muted} height={64} label="Your microphone level" />
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-navy-900/60 p-3">
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">{agent?.name || 'Assistant'}</p>
                  <Waveform analyser={voice.analysers.assistant} active={live} colors={['#3b82f6', '#a78bfa']} height={64} label="Assistant voice level" />
                </div>
              </div>

              {live && (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <IconButton label={voice.muted ? 'Unmute microphone' : 'Mute microphone'} icon={voice.muted ? MicOff : Mic} active={voice.muted} onClick={voice.toggleMute} />
                  <Button variant="secondary" icon={Hand} onClick={voice.interrupt} disabled={voice.status !== 'live'}>Interrupt</Button>
                  <Button variant="danger" icon={PhoneOff} onClick={() => voice.stop('user')}>End</Button>
                </div>
              )}
            </>
          )}

          <ErrorNotice message={voice.error} onRetry={voice.status === 'error' && !missingKey ? start : undefined} />
          {voice.notice && (
            <div role="status" className="flex items-start gap-3 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-3 text-sm text-brand-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1">{voice.notice}</p>
              <button type="button" onClick={voice.dismissNotice} className="text-xs underline">Dismiss</button>
            </div>
          )}
          {engine === 'free' && voice.needsKey && <GeminiKeyForm compact />}

          {voice.status === 'ended' && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              {voice.conversationId && (
                <Link to={`/history/${voice.conversationId}`} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/10">
                  <History className="h-4 w-4" /> View saved conversation
                </Link>
              )}
              <Button
                onClick={() => {
                  voice.reset();
                  if (resumeId) navigate('/voice', { replace: true });
                }}
              >
                New session
              </Button>
            </div>
          )}
        </section>

        {showTranscript && (
          <TranscriptPanel
            title="Live transcript"
            messages={voice.items}
            emptyText="Start a session and the conversation will be transcribed here."
            className="h-[26rem] lg:col-span-2 lg:h-[40rem]"
          />
        )}
      </div>
    </div>
  );
}
