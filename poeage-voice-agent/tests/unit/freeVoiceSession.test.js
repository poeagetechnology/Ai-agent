import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/freeService.js', () => ({
  createFreeConversation: vi.fn().mockResolvedValue('conv-1'),
  addFreeMessage: vi.fn().mockResolvedValue('msg'),
  finalizeFreeConversation: vi.fn().mockResolvedValue(undefined),
  recordFreeUsage: vi.fn().mockResolvedValue(undefined),
}));

const freeService = await import('../../src/services/freeService.js');
const { FreeVoiceSession } = await import('../../src/lib/freeVoiceSession.js');
const { saveFreeSettings } = await import('../../src/lib/freeSettings.js');

const encoder = new TextEncoder();
const frame = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

function streamingResponse(parts, { holdOpen = false, signal } = {}) {
  const body = new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(frame(part)));
      if (!holdOpen) controller.close();
      signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
    },
  });
  return new Response(body, { status: 200 });
}

let recognizers;
let spoken;
let synth;

class FakeRecognition {
  constructor() {
    recognizers.push(this);
    this.started = false;
  }
  start() {
    this.started = true;
  }
  abort() {
    this.started = false;
    this.onend?.();
  }
  stop() {
    this.abort();
  }
  say(text) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
  }
}

const agent = { id: 'poeage-assistant', name: 'Poeage Assistant', instructions: 'Help.', language: 'auto', greeting: '' };
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

function makeSession(overrides = {}) {
  const state = {};
  const session = new FreeVoiceSession({
    uid: 'u1',
    email: 'u@x.com',
    userName: 'Priya',
    agent,
    language: undefined,
    speakLanguage: 'en',
    autoGreeting: false,
    bargeIn: false,
    emit: (patch) => Object.assign(state, patch),
    ...overrides,
  });
  return { session, state };
}

beforeEach(() => {
  recognizers = [];
  spoken = [];
  localStorage.clear();
  saveFreeSettings({ geminiKey: 'test-key', geminiModel: 'gemini-test' });
  vi.clearAllMocks();

  synth = {
    getVoices: () => [{ name: 'Test', lang: 'en-IN' }],
    addEventListener: () => {},
    removeEventListener: () => {},
    cancel: vi.fn(),
    speak: vi.fn((utterance) => {
      spoken.push(utterance.text);
      setTimeout(() => utterance.onend?.(), 5);
    }),
  };
  vi.stubGlobal('speechSynthesis', synth);
  window.speechSynthesis = synth;
  window.SpeechRecognition = FakeRecognition;
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text; } });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }], getAudioTracks: () => [{ enabled: true, stop: vi.fn() }] }) },
  });
});

describe('FreeVoiceSession', () => {
  it('refuses to start without speech support or a Gemini key', async () => {
    delete window.SpeechRecognition;
    const unsupported = makeSession();
    await unsupported.session.start();
    expect(unsupported.state.status).toBe('error');
    expect(unsupported.state.error).toMatch(/Chrome/);

    window.SpeechRecognition = FakeRecognition;
    saveFreeSettings({ geminiKey: '' });
    const noKey = makeSession();
    await noKey.session.start();
    expect(noKey.state.error).toMatch(/Gemini API key/);
  });

  it('runs a full turn: listen, think, speak sentence by sentence, persist, then listen again', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => streamingResponse(['Hello there, friend. ', 'How can I help you today?'])));
    const { session, state } = makeSession();
    await session.start();

    expect(state.status).toBe('live');
    expect(freeService.createFreeConversation).toHaveBeenCalledOnce();
    expect(recognizers).toHaveLength(1);

    recognizers[0].say('What is the weather?');
    await tick(150);

    expect(spoken).toEqual(['Hello there, friend.', 'How can I help you today?']);
    expect(state.items.map((item) => [item.role, item.text])).toEqual([
      ['user', 'What is the weather?'],
      ['assistant', 'Hello there, friend. How can I help you today?'],
    ]);
    expect(freeService.addFreeMessage).toHaveBeenCalledTimes(2);
    expect(freeService.addFreeMessage.mock.calls[0][2]).toMatchObject({ role: 'user', source: 'voice' });
    expect(freeService.addFreeMessage.mock.calls[0][3].title).toBe('What is the weather?');
    expect(state.phase).toBe('listening');

    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.model).toBe('gemini-test');
    expect(body.messages[0].content).toContain('read aloud');
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'What is the weather?' });

    // Half-duplex: the microphone is closed while answering and reopened afterwards.
    await tick(400);
    expect(recognizers.length).toBeGreaterThan(1);
    await session.stop();
  });

  it('interrupts the assistant, keeps what was said and stops speaking', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => streamingResponse(['This is a long first sentence. '], { holdOpen: true, signal: init.signal })));
    const { session, state } = makeSession();
    await session.start();
    recognizers[0].say('Tell me a story');
    await tick(60);

    expect(state.phase).toMatch(/speaking|thinking/);
    session.interrupt();
    await tick(60);

    expect(synth.cancel).toHaveBeenCalled();
    expect(session.busy).toBe(false);
    expect(state.items.at(-1)).toMatchObject({ role: 'assistant', status: 'final', text: 'This is a long first sentence.' });
    await session.stop();
  });

  it('shows friendly errors from Gemini and keeps listening', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 429 })));
    const { session, state } = makeSession();
    await session.start();
    recognizers[0].say('Hello');
    await tick(60);
    expect(state.notice).toMatch(/quota/i);
    expect(session.busy).toBe(false);
    expect(state.status).toBe('live');
    await session.stop();
  });

  it('flags an invalid key so the UI can ask for a new one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('API key not valid', { status: 400 })));
    const { session, state } = makeSession();
    await session.start();
    recognizers[0].say('Hello');
    await tick(60);
    expect(state.needsKey).toBe(true);
    await session.stop();
  });

  it('records duration and usage when the session ends', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => streamingResponse(['Okay, noted. ', 'Anything else?'])));
    const { session, state } = makeSession();
    await session.start();
    recognizers[0].say('Remember the milk');
    await tick(100);
    await session.stop();

    expect(state.status).toBe('ended');
    expect(freeService.finalizeFreeConversation).toHaveBeenCalledWith('conv-1', expect.objectContaining({ durationSeconds: expect.any(Number) }));
    expect(freeService.recordFreeUsage).toHaveBeenCalledWith('u1', expect.objectContaining({ inputTokens: expect.any(Number), outputTokens: expect.any(Number) }));
  });

  it('fails clearly when speech recognition is blocked', async () => {
    const { session, state } = makeSession();
    await session.start();
    session.handleRecognitionError('not-allowed');
    await tick(20);
    expect(state.status).toBe('error');
    expect(state.error).toMatch(/blocked/);
  });

  it('answers a user who talks over the assistant when barge-in is enabled', async () => {
    let call = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => {
      call += 1;
      return call === 1 ? streamingResponse(['First answer that is quite long. '], { holdOpen: true, signal: init.signal }) : streamingResponse(['Second answer is here. ']);
    }));
    const { session, state } = makeSession({ bargeIn: true });
    await session.start();
    recognizers[0].say('Question one');
    await tick(60);
    recognizers.at(-1).say('Actually question two');
    await tick(150);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state.items.map((item) => item.text)).toContain('Second answer is here.');
    expect(state.items.filter((item) => item.role === 'user').map((item) => item.text)).toEqual(['Question one', 'Actually question two']);
    await session.stop();
  });
});
