import { useCallback, useEffect, useRef, useState } from 'react';
import { FreeVoiceSession } from '../lib/freeVoiceSession.js';

const INITIAL = {
  status: 'idle',
  items: [],
  error: null,
  notice: null,
  speaking: null,
  phase: 'listening',
  muted: false,
  conversationId: null,
  elapsed: 0,
  remaining: null,
  needsKey: false,
  analysers: { user: null, assistant: null },
};

/** React wrapper around FreeVoiceSession with the same shape as useRealtimeVoice. */
export function useFreeVoice({ uid, email, userName }) {
  const [state, setState] = useState(INITIAL);
  const sessionRef = useRef(null);

  const emit = useCallback((patch) => setState((prev) => ({ ...prev, ...patch })), []);

  const start = useCallback(
    async ({ agent, language, speakLanguage, autoGreeting = true, bargeIn = false }) => {
      const current = sessionRef.current;
      if (current && !['ended', 'error'].includes(current.status)) return;
      setState({ ...INITIAL, status: 'requesting-mic' });
      const session = new FreeVoiceSession({ uid, email, userName, agent, language, speakLanguage, autoGreeting, bargeIn, emit });
      sessionRef.current = session;
      await session.start();
    },
    [uid, email, userName, emit],
  );

  const stop = useCallback((reason = 'user') => sessionRef.current?.stop(reason), []);
  const interrupt = useCallback(() => sessionRef.current?.interrupt(), []);
  const toggleMute = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const next = !session.muted;
    session.setMuted(next);
    setState((prev) => ({ ...prev, muted: next }));
  }, []);

  const reset = useCallback(() => {
    const session = sessionRef.current;
    if (session && !['ended', 'error'].includes(session.status)) return;
    sessionRef.current = null;
    setState(INITIAL);
  }, []);

  // Leaving the page ends the session and releases the microphone.
  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (session && !['idle', 'ended', 'error'].includes(session.status)) session.stop('user');
    },
    [],
  );

  return {
    ...state,
    isActive: ['requesting-mic', 'connecting', 'live', 'reconnecting', 'ending'].includes(state.status),
    start,
    stop,
    interrupt,
    toggleMute,
    reset,
    dismissNotice: () => setState((prev) => ({ ...prev, notice: null, needsKey: false })),
  };
}
