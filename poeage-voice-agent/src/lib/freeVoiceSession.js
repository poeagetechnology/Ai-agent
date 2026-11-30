import { buildInstructions } from './instructions.js';
import { getFreeSettings, GEMINI_MODELS } from './freeSettings.js';
import { candidateModels, estimateTokens, streamGemini, GeminiError } from './gemini.js';
import { createSentenceChunker } from './sentences.js';
import { createRecognizer, createSpeaker, RECOGNITION_LANGS, speechSupport } from './speech.js';
import { createStreamAnalyser } from './audioAnalyser.js';
import { friendlyError } from './errors.js';
import { addFreeMessage, createFreeConversation, finalizeFreeConversation, recordFreeUsage } from '../services/freeService.js';

const MAX_SESSION_SECONDS = 30 * 60;
const MAX_HISTORY = 24;
const MAX_RECOGNITION_ERRORS = 4;
const FATAL_RECOGNITION_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);

/** Analyser-like object for speech synthesis, which exposes no audio stream: animates while speaking. */
function createSyntheticAnalyser(isSpeaking) {
  let phase = 0;
  return {
    frequencyBinCount: 64,
    getByteFrequencyData(buffer) {
      phase += 0.35;
      const active = isSpeaking();
      for (let i = 0; i < buffer.length; i += 1) {
        const wave = (Math.sin(phase + i * 0.55) + Math.sin(phase * 0.7 + i * 0.21) + 2) / 4;
        buffer[i] = active ? Math.round(60 + wave * 150 * (1 - i / buffer.length)) : 0;
      }
    },
  };
}

/**
 * A complete free voice conversation: browser speech recognition -> Gemini (free tier, streamed) ->
 * browser speech synthesis, with interruptions, mute, reconnect handling and Firestore persistence.
 * Framework-free: the React hook only forwards `emit` updates into state.
 */
export class FreeVoiceSession {
  constructor({ uid, email, userName, agent, language, speakLanguage, autoGreeting, bargeIn, emit }) {
    this.uid = uid;
    this.email = email;
    this.userName = userName;
    this.agent = agent;
    this.language = language;
    this.recognitionLang = RECOGNITION_LANGS[speakLanguage] || RECOGNITION_LANGS.en;
    this.autoGreeting = autoGreeting;
    this.bargeIn = bargeIn;
    this.emit = emit;

    this.status = 'idle';
    this.items = [];
    this.interim = '';
    this.history = [];
    this.lastSeq = 0;
    this.conversationId = null;
    this.firstUserTitleSet = false;
    this.stream = null;
    this.recognizer = null;
    this.speaker = null;
    this.analyserDisposers = [];
    this.abortController = null;
    this.busy = false;
    this.muted = false;
    this.stopping = false;
    this.speaking = false;
    this.recognitionErrors = 0;
    this.pendingText = null;
    this.restartTimer = null;
    this.timer = null;
    this.startedAt = 0;
    this.usage = { inputTokens: 0, outputTokens: 0 };
    this.writes = new Set();
    this.offlineHandler = () => this.handleOffline();
    this.onlineHandler = () => this.handleOnline();
  }

  setStatus(status, extra = {}) {
    this.status = status;
    this.emit({ status, ...extra });
  }

  publish() {
    const items = this.interim
      ? [...this.items, { id: 'interim', role: 'user', text: this.interim, status: 'streaming', seq: this.lastSeq + 1 }]
      : this.items;
    this.emit({
      items,
      speaking: this.speaking ? 'assistant' : this.interim ? 'user' : null,
      phase: this.muted ? 'muted' : this.speaking ? 'speaking' : this.busy ? 'thinking' : 'listening',
    });
  }

  nextSeq() {
    this.lastSeq = Math.max(this.lastSeq + 1, Date.now());
    return this.lastSeq;
  }

  async start() {
    const support = speechSupport();
    if (!support.recognition || !support.synthesis) {
      return this.fail('This browser does not support speech recognition. Please use Google Chrome, Microsoft Edge or Safari.');
    }
    const settings = getFreeSettings();
    if (!settings.geminiKey.trim()) return this.fail('Add your free Gemini API key in Settings first.');

    try {
      this.setStatus('requesting-mic');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.stopping || this.status !== 'requesting-mic') {
        stream.getTracks().forEach((track) => track.stop());
        return undefined;
      }
      this.stream = stream;
      stream.getAudioTracks().forEach((track) => {
        track.onended = () => this.status === 'live' && this.fail('Your microphone was disconnected.');
      });

      const user = createStreamAnalyser(stream);
      if (user) this.analyserDisposers.push(user.dispose);
      this.emit({ analysers: { user: user?.analyser ?? null, assistant: createSyntheticAnalyser(() => this.speaking) } });

      this.setStatus('connecting');
      this.conversationId = await createFreeConversation({
        uid: this.uid,
        email: this.email,
        agent: this.agent,
        mode: 'voice',
        language: this.language,
      });
      this.emit({ conversationId: this.conversationId });

      this.speaker = createSpeaker({
        getSettings: getFreeSettings,
        onSpeakingChange: (value) => {
          this.speaking = value;
          this.publish();
        },
      });
      if (!this.speaker.hasVoiceFor(this.recognitionLang.startsWith('ta') ? 'ta' : 'en')) {
        this.emit({ notice: 'No installed voice matches your language, so the browser default voice will be used. You can install more voices in your system settings.' });
      }

      window.addEventListener('offline', this.offlineHandler);
      window.addEventListener('online', this.onlineHandler);

      this.startedAt = Date.now();
      this.setStatus('live');
      this.timer = setInterval(() => {
        const seconds = Math.floor((Date.now() - this.startedAt) / 1000);
        this.emit({ elapsed: seconds, remaining: Math.max(0, MAX_SESSION_SECONDS - seconds) });
        if (seconds >= MAX_SESSION_SECONDS) this.stop('limit');
      }, 1000);

      this.startRecognition();
      if (this.autoGreeting && this.agent.greeting) {
        this.runTurn(`(The conversation has just started. ${this.agent.greeting})`);
      }
    } catch (error) {
      await this.fail(friendlyError(error, 'Could not start the voice session.'));
    }
    return undefined;
  }

  // ---------- speech recognition ----------
  startRecognition() {
    if (this.status !== 'live' || this.muted || this.stopping || this.recognizer) return;
    const recognizer = createRecognizer({
      lang: this.recognitionLang,
      onSpeechStart: () => {
        if (this.bargeIn && (this.speaking || this.busy)) this.interrupt();
      },
      onInterim: (text) => {
        this.interim = text;
        this.recognitionErrors = 0;
        if (this.bargeIn && (this.speaking || this.busy) && text.split(/\s+/).length >= 2) this.interrupt();
        this.publish();
      },
      onFinal: (text) => {
        this.interim = '';
        this.recognitionErrors = 0;
        this.publish();
        if (this.busy) {
          if (!this.bargeIn) return;
          // The user talked over the assistant: cut it off and answer them once it has stopped.
          this.pendingText = text;
          this.interrupt();
          return;
        }
        this.handleUserText(text);
      },
      onError: (code) => this.handleRecognitionError(code),
      onEnd: () => {
        this.recognizer = null;
        this.interim = '';
        this.publish();
        this.scheduleRecognitionRestart();
      },
    });
    this.recognizer = recognizer;
    try {
      recognizer.start();
    } catch {
      this.recognizer = null;
    }
  }

  stopRecognition() {
    clearTimeout(this.restartTimer);
    const recognizer = this.recognizer;
    this.recognizer = null;
    try {
      recognizer?.abort();
    } catch {
      /* already stopped */
    }
    this.interim = '';
  }

  scheduleRecognitionRestart() {
    clearTimeout(this.restartTimer);
    if (this.status !== 'live' || this.muted || this.stopping) return;
    // Half-duplex: while the assistant is busy the microphone stays closed to avoid hearing itself.
    if (this.busy && !this.bargeIn) return;
    this.restartTimer = setTimeout(() => this.startRecognition(), 300);
  }

  handleRecognitionError(code) {
    if (code === 'no-speech' || code === 'aborted') return;
    if (FATAL_RECOGNITION_ERRORS.has(code)) {
      const message =
        code === 'language-not-supported'
          ? 'Your browser does not support speech recognition for this language.'
          : code === 'audio-capture'
            ? 'No microphone was found or it is in use by another application.'
            : 'Speech recognition was blocked. Allow the microphone for this site and try again.';
      this.fail(message);
      return;
    }
    this.recognitionErrors += 1;
    if (this.recognitionErrors >= MAX_RECOGNITION_ERRORS) {
      this.fail('Speech recognition keeps failing. It needs an internet connection because Chrome and Edge process speech online. Check your connection and try again.');
    }
  }

  handleOffline() {
    if (this.status !== 'live') return;
    this.stopRecognition();
    this.interrupt();
    this.setStatus('reconnecting', { notice: 'You are offline. The conversation will continue when you reconnect.' });
  }

  handleOnline() {
    if (this.status !== 'reconnecting') return;
    this.recognitionErrors = 0;
    this.setStatus('live', { notice: 'Back online.' });
    this.startRecognition();
  }

  // ---------- conversation ----------
  persist(item, extra) {
    if (!this.conversationId) return;
    const write = addFreeMessage(this.conversationId, this.uid, { role: item.role, text: item.text, seq: item.seq, source: 'voice' }, extra)
      .catch(() => this.emit({ notice: 'Some transcript lines could not be saved.' }))
      .finally(() => this.writes.delete(write));
    this.writes.add(write);
  }

  handleUserText(text) {
    const item = { id: `u-${this.nextSeq()}`, role: 'user', text, status: 'final', seq: this.lastSeq };
    this.items = [...this.items, item];
    const title = this.firstUserTitleSet ? undefined : text;
    this.firstUserTitleSet = true;
    this.persist(item, { title, tokens: estimateTokens(text) });
    this.history.push({ role: 'user', content: text });
    this.publish();
    this.runTurn(text, true);
  }

  async runTurn(prompt, alreadyInHistory = false) {
    if (this.busy) return;
    this.busy = true;
    this.stopRecognition();
    this.publish();

    const controller = new AbortController();
    this.abortController = controller;
    const settings = getFreeSettings();
    const chunker = createSentenceChunker();
    const system = buildInstructions(this.agent, { language: this.language, userName: this.userName, spoken: true });
    if (!alreadyInHistory) this.history.push({ role: 'user', content: prompt });
    const messages = [{ role: 'system', content: system }, ...this.history.slice(-MAX_HISTORY)];
    this.usage.inputTokens += estimateTokens(messages.map((m) => m.content).join(' '));

    let reply = '';
    let item = null;
    let speechChain = Promise.resolve();
    const speak = (sentence) => {
      speechChain = speechChain.then(() => (controller.signal.aborted ? undefined : this.speaker.speak(sentence)));
    };

    try {
      await streamGemini({
        apiKey: settings.geminiKey,
        models: candidateModels(settings.geminiModel, GEMINI_MODELS),
        messages,
        signal: controller.signal,
        onText: (delta) => {
          reply += delta;
          if (!item) {
            item = { id: `a-${this.nextSeq()}`, role: 'assistant', text: '', status: 'streaming', seq: this.lastSeq };
            this.items = [...this.items, item];
          }
          item.text = reply;
          this.items = this.items.map((entry) => (entry.id === item.id ? { ...item } : entry));
          chunker.push(delta).forEach(speak);
          this.publish();
        },
      });
      chunker.flush().forEach(speak);
      await speechChain;
    } catch (error) {
      if (error?.name !== 'AbortError') {
        const message = error instanceof GeminiError ? error.message : friendlyError(error, 'The assistant could not reply.');
        this.emit({ notice: message, ...(error?.code === 'gemini/invalid-key' || error?.code === 'gemini/no-key' ? { needsKey: true } : {}) });
      }
    }

    this.abortController = null;
    this.speaker?.cancel();
    if (item && reply.trim()) {
      const finalItem = { ...item, text: reply.trim(), status: 'final' };
      this.items = this.items.map((entry) => (entry.id === item.id ? finalItem : entry));
      this.history.push({ role: 'assistant', content: reply.trim() });
      this.usage.outputTokens += estimateTokens(reply);
      this.persist(finalItem, { tokens: estimateTokens(reply) });
    } else if (item) {
      this.items = this.items.filter((entry) => entry.id !== item.id);
    }

    this.busy = false;
    this.speaking = false;
    this.publish();
    if (this.pendingText && this.status === 'live') {
      const text = this.pendingText;
      this.pendingText = null;
      this.handleUserText(text);
      return;
    }
    this.scheduleRecognitionRestart();
  }

  /** Stops the assistant mid-sentence (button, or the user starting to talk with barge-in enabled). */
  interrupt() {
    this.abortController?.abort();
    this.speaker?.cancel();
  }

  setMuted(muted) {
    this.muted = muted;
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    if (muted) this.stopRecognition();
    else this.startRecognition();
    this.publish();
  }

  releaseResources() {
    clearInterval(this.timer);
    clearTimeout(this.restartTimer);
    window.removeEventListener('offline', this.offlineHandler);
    window.removeEventListener('online', this.onlineHandler);
    this.interrupt();
    this.stopRecognition();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.analyserDisposers.forEach((dispose) => dispose());
    this.analyserDisposers = [];
    this.speaking = false;
    this.busy = false;
    this.emit({ analysers: { user: null, assistant: null }, speaking: null, phase: 'listening' });
  }

  async finalize() {
    if (!this.conversationId) return;
    await Promise.race([Promise.allSettled([...this.writes]), new Promise((resolve) => setTimeout(resolve, 5000))]);
    const seconds = this.startedAt ? (Date.now() - this.startedAt) / 1000 : 0;
    await finalizeFreeConversation(this.conversationId, { durationSeconds: seconds }).catch(() => {});
    await recordFreeUsage(this.uid, {
      voiceSeconds: Math.min(86400, seconds),
      inputTokens: this.usage.inputTokens,
      outputTokens: this.usage.outputTokens,
    }).catch(() => {});
  }

  async stop(reason = 'user') {
    if (this.stopping || ['idle', 'ended', 'error'].includes(this.status)) return;
    this.stopping = true;
    this.setStatus('ending');
    this.releaseResources();
    await this.finalize();
    this.stopping = false;
    this.setStatus('ended', reason === 'limit' ? { notice: 'Session time limit reached.' } : {});
  }

  async fail(message) {
    if (this.stopping) return;
    this.stopping = true;
    this.releaseResources();
    this.emit({ error: message });
    this.setStatus('error');
    await this.finalize();
    this.stopping = false;
  }
}
