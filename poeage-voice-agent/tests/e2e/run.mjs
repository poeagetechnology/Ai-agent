// Starts the Firebase emulators (auth, firestore, storage, functions) and runs the backend
// integration suite against them. OpenAI is replaced by a local fake server so no key or
// network access is needed. The fake exists only in this test harness.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

// The functions emulator reads params from functions/.env.local. Use a throwaway copy for the run
// and restore whatever the developer had afterwards.
const envFile = 'functions/.env.local';
const previous = existsSync(envFile) ? readFileSync(envFile, 'utf8') : null;
// The emulator prefers functions/.secret.local over the environment, so shadow it for the run too.
const secretFile = 'functions/.secret.local';
const previousSecret = existsSync(secretFile) ? readFileSync(secretFile, 'utf8') : null;
writeFileSync(secretFile, 'OPENAI_API_KEY=sk-test-key-not-real\n');
writeFileSync(
  envFile,
  [
    'OPENAI_REALTIME_MODEL=gpt-realtime-2',
    'OPENAI_TRANSCRIBE_MODEL=gpt-4o-mini-transcribe',
    'OPENAI_TEXT_MODEL=gpt-4o-mini',
    'DAILY_VOICE_LIMIT_MINUTES=60',
    'MAX_SESSION_MINUTES=15',
    'DAILY_TEXT_LIMIT=200',
    'ADMIN_EMAILS=admin@poeage.test',
    'USAGE_TIMEZONE=Asia/Kolkata',
    '',
  ].join('\n'),
);

const restore = () => {
  if (previous === null) rmSync(envFile, { force: true });
  else writeFileSync(envFile, previous);
  if (previousSecret === null) rmSync(secretFile, { force: true });
  else writeFileSync(secretFile, previousSecret);
};

const child = spawn('npx firebase emulators:exec --only auth,functions,firestore,storage --project demo-poeage "vitest run --config vitest.e2e.config.js"', {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    OPENAI_API_KEY: 'sk-test-key-not-real',
    OPENAI_BASE_URL: 'http://127.0.0.1:8787/v1',
  },
});

child.on('exit', (code) => {
  restore();
  process.exit(code ?? 1);
});
