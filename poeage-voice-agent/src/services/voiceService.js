import { httpsCallable } from 'firebase/functions';
import { getFirebase } from '../config/firebase.js';

const call = (name, data) => httpsCallable(getFirebase().functions, name)(data).then((result) => result.data);

/** Server-authenticated: returns a short-lived Realtime client secret plus session metadata. */
export const createRealtimeSession = ({ agentId, language, conversationId }) =>
  call('createRealtimeSession', { agentId, language, conversationId });

export const endVoiceSession = ({ conversationId, usage, reason }) =>
  call('endVoiceSession', { conversationId, usage, reason });
