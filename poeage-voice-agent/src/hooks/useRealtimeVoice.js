import { useCallback, useEffect, useRef, useState } from 'react';
import { openRealtimeConnection } from '../lib/realtimeClient.js';
import { createTranscriptState, reduceRealtimeEvent } from '../lib/realtimeEvents.js';
import { createStreamAnalyser } from '../lib/audioAnalyser.js';
import { friendlyError } from '../lib/errors.js';
import { createRealtimeSession, endVoiceSession } from '../services/voiceService.js';
import { addVoiceMessage } from '../services/conversationService.js';

const MAX_RECONNECT_ATTEMPTS = 4;
const DISCONNECT_GRACE_MS = 4000;
const IGNORED_ERROR_CODES = new Set(['response_cancel_not_active', 'input_audio_buffer_commit_empty']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitForOnline(timeoutMs = 30000) {
  if (navigator.onLine) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (value) => {
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      resolve(value);
    };
    const onOnline = () => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    window.addEventListener('online', onOnline);
  });
}

/**
 * Owns the whole voice session lifecycle: microphone, server-issued session, WebRTC
 * connection, transcript capture/persistence, interruptions and automatic reconnects.
 *
 * status: idle | requesting-mic | connecting | live | reconnecting | ending | ended | error
 */
export function useRealtimeVoice({ uid }) {
  const [status, setStatusState] = useState('idle');
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [speaking, setSpeaking] = useState(null);
  const [muted, setMuted] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [remaining, setRemaining] = useState(null);
  const [analysers, setAnalysers] = useState({ user: null, assistant: null });

  const ref = useRef({
    status: 'idle',
    attempt: 0,
    conn: null,
    stream: null,
    audio: null,
    transcript: createTranscriptState(),
    params: null,
    conversationId: null,
    maxSeconds: 0,
    segmentStartedAt: 0,
    sessionStartedAt: 0,
    timer: null,
    disconnectTimer: null,
    stopping: false,
    reconnecting: false,
    writes: new Set(),
    disposers: { user: null, assistant: null },
  });

  const setStatus = useCallback((value) => {
    ref.current.status = value;
    setStatusState(value);
  }, []);

  const persist = useCallback(
    (item) => {
      const r = ref.current;
      if (!r.conversationId) return;
      const write = addVoiceMessage(r.conversationId, uid, { role: item.role, text: item.text, seq: item.seq })
        .catch(() => setNotice('Some transcript lines could not be saved.'))
        .finally(() => r.writes.delete(write));
      r.writes.add(write);
    },
    [uid],
  );

  const handleEvent = useCallback(
    (attempt, event) => {
      const r = ref.current;
      if (attempt !== r.attempt) return;
      const result = reduceRealtimeEvent(r.transcript, event);
      r.transcript = result.state;
      setItems(result.state.items);
      setSpeaking(result.state.userSpeaking ? 'user' : result.state.assistantSpeaking ? 'assistant' : null);
      result.finalized.forEach(persist);
      if (result.error && !IGNORED_ERROR_CODES.has(result.error.code)) setNotice(result.error.message);
    },
    [persist],
  );

  const releaseAnalyser = (side) => {
    const r = ref.current;
    r.disposers[side]?.();
    r.disposers[side] = null;
    setAnalysers((prev) => ({ ...prev, [side]: null }));
  };

  const attachAnalyser = (side, stream) => {
    releaseAnalyser(side);
    const created = createStreamAnalyser(stream);
    if (!created) return;
    ref.current.disposers[side] = created.dispose;
    setAnalysers((prev) => ({ ...prev, [side]: created.analyser }));
  };

  const teardownConnection = () => {
    const r = ref.current;
    r.attempt += 1;
    clearTimeout(r.disconnectTimer);
    r.conn?.close();
    r.conn = null;
    if (r.audio) r.audio.srcObject = null;
    releaseAnalyser('assistant');
  };

  const releaseMedia = () => {
    const r = ref.current;
    clearInterval(r.timer);
    r.timer = null;
    r.stream?.getTracks().forEach((track) => track.stop());
    r.stream = null;
    releaseAnalyser('user');
    setSpeaking(null);
  };

  const reconnectRef = useRef(null);

  const onConnectionState = useCallback((attempt, state) => {
    const r = ref.current;
    if (attempt !== r.attempt || r.stopping || r.status !== 'live') return;
    clearTimeout(r.disconnectTimer);
    if (state === 'disconnected') {
      // Brief network blips often recover on their own.
      r.disconnectTimer = setTimeout(() => reconnectRef.current?.(), DISCONNECT_GRACE_MS);
    } else if (state === 'failed' || state === 'closed') {
      reconnectRef.current?.();
    }
  }, []);

  const connect = useCallback(async () => {
    const r = ref.current;
    const { agentId, language } = r.params;
    const session = await createRealtimeSession({ agentId, language, conversationId: r.conversationId });
    r.conversationId = session.conversationId;
    setConversationId(session.conversationId);
    r.maxSeconds = session.maxSessionSeconds;

    r.attempt += 1;
    const attempt = r.attempt;
    const connection = await openRealtimeConnection({
      clientSecret: session.clientSecret,
      stream: r.stream,
      onEvent: (event) => handleEvent(attempt, event),
      onRemoteStream: (stream) => {
        if (attempt !== ref.current.attempt) return;
        if (!ref.current.audio) {
          ref.current.audio = new Audio();
          ref.current.audio.autoplay = true;
        }
        ref.current.audio.srcObject = stream;
        ref.current.audio.play().catch(() => setNotice('Audio playback is blocked. Click anywhere on the page to hear the assistant.'));
        attachAnalyser('assistant', stream);
      },
      onConnectionState: (state) => onConnectionState(attempt, state),
    });

    if (attempt !== r.attempt) {
      connection.close();
      return session;
    }
    r.conn = connection;
    r.segmentStartedAt = Date.now();
    return session;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleEvent, onConnectionState]);

  const fail = useCallback(
    async (message) => {
      const r = ref.current;
      if (r.stopping) return;
      r.stopping = true;
      teardownConnection();
      releaseMedia();
      setError(message);
      setStatus('error');
      if (r.conversationId) {
        await endVoiceSession({
          conversationId: r.conversationId,
          usage: r.transcript.usage,
          reason: 'error',
        }).catch(() => {});
      }
      r.stopping = false;
      r.reconnecting = false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setStatus],
  );

  const reconnect = useCallback(async () => {
    const r = ref.current;
    if (r.reconnecting || r.stopping || !['live', 'reconnecting'].includes(r.status)) return;
    r.reconnecting = true;
    setStatus('reconnecting');
    setNotice('Connection lost. Reconnecting…');
    teardownConnection();

    let lastError = null;
    for (let attemptNo = 1; attemptNo <= MAX_RECONNECT_ATTEMPTS; attemptNo += 1) {
      if (r.stopping) return;
      if (!(await waitForOnline())) break;
      await sleep(Math.min(8000, 1000 * 2 ** (attemptNo - 1)));
      if (r.stopping) return;
      try {
        await connect();
        if (r.stopping) return;
        r.reconnecting = false;
        setStatus('live');
        setNotice('Reconnected.');
        return;
      } catch (err) {
        lastError = err;
        teardownConnection();
        if (err?.retryable === false || ['functions/resource-exhausted', 'functions/permission-denied', 'functions/unauthenticated'].includes(err?.code)) break;
      }
    }
    r.reconnecting = false;
    await fail(lastError ? friendlyError(lastError) : 'The connection was lost and could not be restored. Please start a new session.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connect, fail, setStatus]);

  useEffect(() => {
    reconnectRef.current = reconnect;
  }, [reconnect]);

  const stop = useCallback(
    async (reason = 'user') => {
      const r = ref.current;
      if (r.stopping || ['idle', 'ended', 'error'].includes(r.status)) return;
      r.stopping = true;
      setStatus('ending');
      teardownConnection();
      releaseMedia();

      // Make sure every transcript line is saved before the session is finalised.
      await Promise.race([Promise.allSettled([...r.writes]), sleep(5000)]);

      if (r.conversationId) {
        await endVoiceSession({ conversationId: r.conversationId, usage: r.transcript.usage, reason }).catch(() =>
          setNotice('The session ended but its usage could not be recorded.'),
        );
      }
      if (reason === 'limit') setNotice('Session time limit reached.');
      r.stopping = false;
      r.reconnecting = false;
      setStatus('ended');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setStatus],
  );

  const start = useCallback(
    async ({ agentId, language, autoGreeting = true, resumeConversationId = null, initialMessages = [] }) => {
      const r = ref.current;
      if (!['idle', 'ended', 'error'].includes(r.status)) return;

      r.params = { agentId, language };
      r.conversationId = resumeConversationId;
      r.transcript = createTranscriptState();
      if (initialMessages.length > 0) {
        r.transcript.items = initialMessages.map((m) => ({ id: m.id, role: m.role, text: m.text, status: 'final', seq: m.seq }));
        r.transcript.lastSeq = Math.max(...initialMessages.map((m) => m.seq || 0));
      }
      setItems(r.transcript.items);
      setError(null);
      setNotice(null);
      setElapsed(0);
      setMuted(false);
      setConversationId(resumeConversationId);

      try {
        setStatus('requesting-mic');
        if (!navigator.mediaDevices?.getUserMedia) {
          const unsupported = new Error('Voice is not supported in this browser or requires HTTPS.');
          unsupported.name = 'SecurityError';
          throw unsupported;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        // The page may have been left while the browser permission prompt was open.
        if (r.status !== 'requesting-mic') {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        r.stream = stream;
        r.stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            if (['live', 'reconnecting'].includes(ref.current.status)) fail('Your microphone was disconnected.');
          };
        });
        attachAnalyser('user', r.stream);

        setStatus('connecting');
        const session = await connect();
        if (r.status !== 'connecting') {
          teardownConnection();
          releaseMedia();
          if (session?.conversationId) {
            endVoiceSession({ conversationId: session.conversationId, usage: { inputTokens: 0, outputTokens: 0 }, reason: 'user' }).catch(() => {});
          }
          return;
        }
        r.sessionStartedAt = Date.now();
        setStatus('live');

        if (autoGreeting && session.greeting) {
          r.conn?.send({ type: 'response.create', response: { instructions: session.greeting } });
        }

        r.timer = setInterval(() => {
          const now = Date.now();
          setElapsed(Math.floor((now - r.sessionStartedAt) / 1000));
          const left = r.maxSeconds - Math.floor((now - r.segmentStartedAt) / 1000);
          setRemaining(Math.max(0, left));
          if (left <= 0 && ref.current.status === 'live') stop('limit');
        }, 1000);
      } catch (err) {
        teardownConnection();
        releaseMedia();
        const message = friendlyError(err, 'Could not start the voice session.');
        setError(message);
        setStatus('error');
        if (r.conversationId) {
          endVoiceSession({ conversationId: r.conversationId, usage: { inputTokens: 0, outputTokens: 0 }, reason: 'error' }).catch(() => {});
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connect, fail, stop, setStatus],
  );

  const interrupt = useCallback(() => {
    const conn = ref.current.conn;
    conn?.send({ type: 'response.cancel' });
    conn?.send({ type: 'output_audio_buffer.clear' });
  }, []);

  const toggleMute = useCallback(() => {
    const tracks = ref.current.stream?.getAudioTracks() ?? [];
    const nextMuted = tracks.some((track) => track.enabled);
    tracks.forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  }, []);

  const reset = useCallback(() => {
    if (!['ended', 'error'].includes(ref.current.status)) return;
    ref.current.transcript = createTranscriptState();
    setItems([]);
    setError(null);
    setNotice(null);
    setConversationId(null);
    setStatus('idle');
  }, [setStatus]);

  // Network drops: react immediately instead of waiting for ICE to time out.
  useEffect(() => {
    const onOffline = () => {
      if (ref.current.status === 'live') reconnectRef.current?.();
    };
    window.addEventListener('offline', onOffline);
    return () => window.removeEventListener('offline', onOffline);
  }, []);

  // Leaving the page ends the session so the microphone is released and usage is recorded.
  useEffect(() => {
    const r = ref.current;
    return () => {
      if (['live', 'reconnecting', 'connecting', 'requesting-mic'].includes(r.status)) {
        r.attempt += 1;
        r.conn?.close();
        r.stream?.getTracks().forEach((track) => track.stop());
        clearInterval(r.timer);
        clearTimeout(r.disconnectTimer);
        r.disposers.user?.();
        r.disposers.assistant?.();
        if (r.audio) r.audio.srcObject = null;
        if (r.conversationId) {
          endVoiceSession({ conversationId: r.conversationId, usage: r.transcript.usage, reason: 'user' }).catch(() => {});
        }
        r.status = 'ended';
      }
    };
  }, []);

  return {
    status,
    items,
    error,
    notice,
    speaking,
    muted,
    conversationId,
    elapsed,
    remaining,
    analysers,
    isActive: ['requesting-mic', 'connecting', 'live', 'reconnecting', 'ending'].includes(status),
    start,
    stop,
    interrupt,
    toggleMute,
    reset,
    dismissNotice: () => setNotice(null),
  };
}
