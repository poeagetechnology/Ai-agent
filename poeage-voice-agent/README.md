# Poeage AI Voice Agent

Real-time, bilingual (Tamil + English) AI voice assistant by **Poeage Technology Private Limited**.

It has two engines:

| Engine | Cost | How it works |
| --- | --- | --- |
| **Free (default)** | **Free**: Firebase Spark plan + Gemini free tier | Browser speech recognition -> Google **Gemini** free tier (streamed) -> browser speech synthesis. No Cloud Functions needed. |
| **OpenAI Realtime** (optional) | Paid (OpenAI + Firebase Blaze) | **WebRTC** to the OpenAI Realtime API. An authenticated **Cloud Function** mints a short-lived client secret; the API key never reaches the browser. |

The free engine is on unless you set `VITE_ENABLE_OPENAI=true`.

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS 4, React Router |
| Auth | Firebase Authentication (email/password + Google) |
| Data | Cloud Firestore with per-user data isolation |
| Voice (free) | Web Speech API (recognition + synthesis), Gemini free tier via its OpenAI-compatible endpoint |
| Voice (optional) | OpenAI Realtime over WebRTC, Cloud Functions v2 (Node 22) |
| Files | Firebase Storage (avatars; new Firebase projects need the Blaze plan for Storage, so uploads may be unavailable on Spark) |

## Free mode (Spark plan) quick start

```bash
cd poeage-voice-agent
npm install
npm run emulators:free        # Auth + Firestore + Storage emulators   (UI: http://127.0.0.1:4000)
npm run dev:emulated          # http://localhost:5173
```

1. Register, open **Voice** and paste your free Gemini key (get one at <https://aistudio.google.com/apikey>, no card needed).
   The key is stored only in your browser (`localStorage`) and sent only to Google.
2. Pick an agent, choose which language you will **speak** (browser speech recognition understands one language at a time),
   and press the microphone. Use **Chrome, Edge or Safari**: Firefox has no speech recognition.
3. The assistant answers aloud. While it speaks the microphone is closed (so it does not hear itself); press **Interrupt**,
   or enable **Interrupt by speaking** (use headphones) to cut in by talking.

Notes on free mode:

- Chrome and Edge send speech to their own speech services, so recognition needs an internet connection. Tamil recognition
  works in Chrome/Edge (`ta-IN`); Tamil *speech output* needs a Tamil voice installed on the device (Android and Windows
  usually have one; choose voices in **Settings**).
- Gemini's free tier is rate limited (the app shows a friendly message when the quota is hit) and Google may use free-tier
  traffic to improve its products. Do not speak confidential information to the free engine.
- Conversations, transcripts and usage are saved to Firestore by the browser; the security rules restrict this to the
  signed-in owner's own `engine: "free"` data. Free usage is self-reported and never used for quotas.
- No Cloud Functions are deployed on Spark, so the admin role is a document in the `admins` collection (see *Admin on the
  free plan*), and the admin overview is computed from the usage documents.

### Deploy for free

```bash
npx firebase login
npm run deploy:free                  # builds, deploys Firestore rules/indexes and Hosting (no Functions)
```

The app and the CLI use the `poeage-ai-agent` Firebase project by default (`src/config/firebase.js`, `.firebaserc`). To use
another project, set all `VITE_FIREBASE_*` values and run `npx firebase use --add`.

Enable **Authentication** (Email/Password and Google) and **Firestore** in the console first. Add your hosting domain to
Authentication -> Settings -> Authorized domains.

### Admin on the free plan

Create the first admin by hand: in the Firebase console open Firestore, add a document `admins/<your-uid>` (any field, for
example `createdAt`). Your uid is shown in Authentication -> Users. After that, admins can promote/disable other users in
**Admin -> Users**. (With Cloud Functions the admin role is a custom claim set from `ADMIN_EMAILS` instead.)

## Features

- Registration, login, Google sign-in, password reset, email verification, account deletion
- Real-time voice conversations: microphone permission handling, spoken replies, interruptions, mute, end session
- Tamil, English or automatic Tamil/English (including mixed "Tanglish") per agent or per session
- Live waveform for both the microphone and the assistant, animated microphone orb, live transcript
- Network handling: offline detection pauses and resumes the conversation; OpenAI mode also reconnects and resumes with earlier turns
- Text chat with the same agents (free engine or OpenAI)
- Multiple agents: built-in agents plus user-created agents with personality, instructions, language and opening line
- Conversation history with search, rename, export, delete, "continue by voice / chat"
- User dashboard (usage, chart, recent conversations)
- Admin dashboard (platform analytics, user management, all conversations, system agents, audit log)
- Responsive desktop and mobile UI (sidebar, drawer and bottom tab bar)

## Optional OpenAI Realtime mode

```
Browser ──(1) callable: createRealtimeSession ──► Cloud Function ──(2) POST /v1/realtime/client_secrets ──► OpenAI
   │                                                  │  verifies Firebase ID token, user status, agent access,
   │◄────────── (3) { clientSecret, conversationId }──┘  daily quota; builds instructions server-side;
   │                                                     creates the conversation document
   │
   └──(4) WebRTC SDP offer + ephemeral key ──► OpenAI /v1/realtime/calls   (audio + "oai-events" data channel)
   │
   └──(5) transcripts ──► Firestore (rules: owner only, active voice sessions only)
   └──(6) callable: endVoiceSession ──► Cloud Function  (server-computed duration, usage + analytics rollups)
```

Security properties:

- `OPENAI_API_KEY` is a Cloud Functions **secret**; it exists only in the functions runtime.
- The agent instructions are assembled in the function from Firestore; the browser cannot override them.
- Billable duration is computed on the server from timestamps and capped, never taken from the client.
- Conversations, usage and analytics documents are written only by Cloud Functions (Admin SDK). Clients can only
  read their own data, append voice transcript lines to their own *active* voice conversation and rename a conversation.
- Roles use Firebase **custom claims** (`admin: true`); `users.role` is a display mirror that clients cannot write.
- Admin bootstrap (`ADMIN_EMAILS`) requires a **verified** email address.
- A scheduled function closes voice sessions whose browser disappeared.

### Firestore model

| Collection | Written by | Notes |
| --- | --- | --- |
| `users/{uid}` | function or owner's browser (create), owner (name, photo, preferences) | role/disabled can never be self-assigned |
| `agents/{id}` | admin (system agents, `ownerId == null`), owner (own agents) | validated by rules |
| `conversations/{id}` | free: owner's browser; OpenAI: functions only (owner may rename) | `mode: voice \| text`, `engine: free \| openai` |
| `conversations/{id}/messages/{id}` | functions (OpenAI text), owner's browser (voice and free) | ordered by `seq` |
| `usageDaily/{uid_YYYY-MM-DD}` | functions | OpenAI-mode usage; backs the daily quota |
| `freeUsageDaily/{uid_YYYY-MM-DD}` | owner's browser | free-mode usage for dashboards only (never a quota) |
| `admins/{uid}` | console / existing admins | free-plan admin list (alternative to the `admin` custom claim) |
| `statsDaily/{YYYY-MM-DD}`, `stats/global` | functions | OpenAI-mode rollups (the admin overview is computed from usage documents) |
| `auditLogs/{id}` | functions, or admins' browsers on the free plan | admin role/disable actions |

## Project structure

```
poeage-voice-agent/
├── src/
│   ├── config/firebase.js        Firebase initialisation + emulator wiring
│   ├── context/                  Auth, agents and toast providers
│   ├── hooks/useRealtimeVoice.js Voice session lifecycle (mic, WebRTC, transcripts, reconnect)
│   ├── lib/                      realtimeClient (WebRTC), realtimeEvents (transcript reducer), audio analyser, formatting, errors
│   ├── services/                 Firebase service layer (auth, users, agents, conversations, voice, usage, admin)
│   ├── components/               ui, layout, voice (waveform, mic orb, transcript), charts, agents
│   └── pages/                    Auth, Dashboard, Voice, Chat, History, Conversation, Agents, Settings, Admin
├── functions/
│   ├── index.js                  Function exports
│   └── src/                      users, voice, text, maintenance, openai, usage, agents, config, utils
├── tests/                        unit (Vitest), rules (emulator), e2e (emulator backend integration)
├── firestore.rules  firestore.indexes.json  storage.rules  firebase.json  .firebaserc
└── .env.example  functions/.env.example  .env.emulator
```

## Prerequisites

- Node.js **20.19+** (22 recommended)
- Java 11+ (required by the Firestore/Storage emulators)
- A Firebase project on the **Blaze** plan (Cloud Functions need it; scheduled functions need Cloud Scheduler)
- An OpenAI API key with Realtime API access

## Local development with the emulators (OpenAI mode)

Free mode needs only `npm run emulators:free` and `npm run dev:emulated` (see above). For the OpenAI mode run the full
suite including Cloud Functions and use the `emulator-openai` Vite mode:

```bash
cd poeage-voice-agent
npm install
npm run functions:install

# terminal 1: Auth, Firestore, Storage, Functions and Hosting emulators (Emulator UI: http://127.0.0.1:4000)
# put your key in functions/.secret.local (OPENAI_API_KEY=sk-...), or export it in the shell:
export OPENAI_API_KEY=sk-...        # PowerShell: $env:OPENAI_API_KEY="sk-..."
npm run emulators

# terminal 2: the web app wired to the emulators, with the OpenAI mode enabled
npm run dev:emulated:openai         # http://localhost:5173
```

The first emulator start creates `functions/.env.local` with the function parameters (git-ignored). Edit
`ADMIN_EMAILS` there to become an admin locally: sign up with that email, open the Auth emulator UI
(`http://127.0.0.1:4000/auth`), mark the email as verified, then press **I have verified** in the app banner.

`npm run emulators:persist` keeps emulator data between runs in `.emulator-data/`.

Voice needs a microphone and a secure origin (`localhost` is fine). The emulated backend still calls the real OpenAI API.

## Configuration

### Frontend (`.env.local` / `.env.production`) - copy from `.env.example`

| Variable | Purpose |
| --- | --- |
| `VITE_FIREBASE_*` | Firebase web app config (public identifiers, not secrets). Defaults to the `poeage-ai-agent` project |
| `VITE_FUNCTIONS_REGION` | Must match `FUNCTIONS_REGION` (default `us-central1`) |
| `VITE_DAILY_VOICE_LIMIT_MINUTES`, `VITE_USAGE_TIMEZONE` | Display only; the server enforces limits |
| `VITE_USE_EMULATORS` | `true` to use local emulators (set by `dev:emulated`) |
| `VITE_ENABLE_OPENAI` | `true` enables the OpenAI Realtime mode (needs Cloud Functions / Blaze). Default `false` |
| `VITE_GEMINI_API_KEY` | Optional shared Gemini key baked into the bundle (public!). Normally users add their own in Settings |
| `VITE_GEMINI_ENDPOINT` | Testing only: point the free engine at a local fake (`node tests/e2e/fake-gemini.mjs`) |

### Cloud Functions (`functions/.env` or `functions/.env.<projectId>`) - copy from `functions/.env.example`

| Variable | Default | Purpose |
| --- | --- | --- |
| `FUNCTIONS_REGION` | `us-central1` | Deployment region |
| `OPENAI_REALTIME_MODEL` | `gpt-realtime-2` | Realtime voice model |
| `OPENAI_TRANSCRIBE_MODEL` | `gpt-4o-mini-transcribe` | Input transcription model |
| `OPENAI_TEXT_MODEL` | `gpt-4o-mini` | Text chat model |
| `DAILY_VOICE_LIMIT_MINUTES` | `60` | Per-user daily voice allowance |
| `MAX_SESSION_MINUTES` | `15` | Maximum length of one voice session |
| `DAILY_TEXT_LIMIT` | `200` | Per-user daily text messages |
| `ADMIN_EMAILS` | empty | Comma separated emails promoted to admin (verified email required) |
| `USAGE_TIMEZONE` | `Asia/Kolkata` | Day boundary for quotas and analytics |

Secret (never in a file): `OPENAI_API_KEY`.

## Deployment (OpenAI mode, paid)

Free deployment is described at the top. These steps add Cloud Functions and the OpenAI engine and need the Blaze plan.

1. **Create the Firebase project** and a web app. In the console enable **Authentication** (Email/Password and Google),
   **Firestore** and **Storage**.
2. **Point the CLI at it**: `npx firebase login`, then set your project id in `.firebaserc`
   (or `npx firebase use --add`).
3. **Configure the frontend**: copy `.env.example` to `.env.production`, fill in the web app values and set `VITE_ENABLE_OPENAI=true`.
4. **Configure the functions**: copy `functions/.env.example` to `functions/.env`; set `ADMIN_EMAILS`, region and limits.
5. **Store the OpenAI key as a secret**:
   ```bash
   npx firebase functions:secrets:set OPENAI_API_KEY
   ```
6. **Validate**: `npm run validate` (lint, unit tests, production build, function tests) and, with Java installed,
   `npm run test:rules` and `npm run test:e2e`.
7. **Deploy everything**:
   ```bash
   npm run functions:install
   npm run deploy          # builds, then deploys rules, indexes, functions and hosting
   ```
   Or individually: `npm run deploy:rules`, `npm run deploy:functions`, `npm run deploy:hosting`.
8. **Create the first admin**: register with an address listed in `ADMIN_EMAILS`, verify the email, then sign in again
   (or press **I have verified**). Further admins are managed in **Admin → Users**.
9. In Authentication → Settings add your hosting domain to *Authorized domains* (needed for Google sign-in).

Firestore indexes are in `firestore.indexes.json` and deploy with `npm run deploy:rules`.

## Testing

| Command | What it covers |
| --- | --- |
| `npm run lint` | ESLint (React hooks rules included) |
| `npm test` | Unit tests: free voice session (mocked speech + Gemini), Gemini streaming client, sentence chunker, transcript reducer, usage merge, formatting |
| `npm --prefix functions test` | Function helpers: instructions, quotas math, session config |
| `npm run test:rules` | Firestore and Storage security rules on the emulators |
| `npm run test:e2e` | Backend integration on the emulators: sign-up, profile bootstrap, admin promotion, ephemeral secret creation, transcript writes under rules, usage accounting, resume, quotas, text chat, deletion, admin actions. OpenAI is replaced by a local fake server inside the test only. |

The microphone-to-speech legs need a real browser, microphone and key, so they are verified manually: the OpenAI WebRTC
leg (`npm run emulators` + `npm run dev:emulated:openai`) and browser speech recognition/synthesis in free mode. Free-mode
text chat can be tried without a Gemini key: run `node tests/e2e/fake-gemini.mjs`, start Vite with
`VITE_GEMINI_ENDPOINT=http://127.0.0.1:8788/v1/chat/completions` and use the key `fake-key`.

## Operations notes

- **Cost control**: per-user daily voice/text limits and per-session cap are enforced server-side. Lower
  `MAX_SESSION_MINUTES` / `DAILY_VOICE_LIMIT_MINUTES` to tighten spend.
- **Token usage** shown for voice sessions is reported by the browser from `response.done` events and is approximate;
  billable *duration* is measured on the server.
- **Logs**: `npx firebase functions:log`. The OpenAI key and client secrets are never logged.
- **Hardening suggestions**: enable Firebase App Check for callable functions, add a custom domain, and review
  OpenAI project-level spend limits.
- **Browser support**: OpenAI mode needs WebRTC and `getUserMedia`. Free mode needs the Web Speech API (Chrome, Edge, Safari;
  not Firefox). HTTPS is required in production for both.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| "The Gemini API key is not valid" | Create a new key at aistudio.google.com/apikey and save it again in Settings |
| "free Gemini quota is used up" | Free-tier rate limit; wait a minute (daily limits reset at midnight Pacific time) |
| "Speech recognition keeps failing" | Chrome/Edge need internet for recognition; check the connection and use HTTPS or localhost |
| Replies are not spoken in Tamil | No Tamil voice installed on the device; install one in system speech settings, then pick it in Settings |
| "Firebase is not configured" screen | Only some `VITE_FIREBASE_*` values are set; set all of them or none |
| "Microphone access was blocked" | Allow the microphone in the browser address bar and retry |
| "The AI service is not configured correctly" | `OPENAI_API_KEY` secret missing/invalid or the project lacks Realtime access |
| "You have used today's voice allowance" | Daily limit reached; raise `DAILY_VOICE_LIMIT_MINUTES` or wait for the day rollover |
| Admin link missing after promotion | Press **I have verified** or sign out and in to refresh the ID token |
| Emulator warns about Node version | Functions declare Node 22; the emulator uses your local Node and still works |

---

© Poeage Technology Private Limited
