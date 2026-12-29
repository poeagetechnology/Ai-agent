# Poeage Voice AI

English/Tamil lead qualification phone agent using Exotel AgentStream and OpenAI Realtime. The web console, protected call API, voice gateway, and PostgreSQL lead/call store are separate workspaces.

The browser-based voice assistant in [poeage-voice-agent](poeage-voice-agent/README.md) is a separate Firebase app with its own setup.

## Local development

Requires Node.js 20+ and Docker Compose.

1. Copy `.env.example` to `.env`.
2. Set `ADMIN_TOKEN` and `SERVICE_TOKEN` to different random values of at least 32 characters. Keep credentials in `.env`; do not paste them into chat or commit them.
3. Configure the local database and start it:

   ```sh
   npm install
   npm run db:up
   npm run db:migrate
   ```

4. Run all three development processes:

   ```sh
   npm start
   ```

The web console is at `http://localhost:3000`, the API at `http://localhost:3001`, and the voice gateway at `http://localhost:3002/health`. Enter the local admin token in the console.

`npm run build` builds the web app. `npm test` runs the web, API, and voice-gateway test suites.

`npm run test:integration` runs complete simulated calls through the real API, voice gateway, and PostgreSQL, with local stand-ins for Exotel and OpenAI. Point `TEST_DATABASE_URL` at a separate, migrated database, because the test empties its lead and call tables.

## Deployment

`npm run deploy` runs everything on one server with automatic HTTPS. See the [deployment guide](docs/deployment/README.md).

## Provider setup

Real calls require an Exotel account with AgentStream enabled, an ExoPhone, an OpenAI API key, public HTTPS/WSS endpoints, and the Exotel call flows described in [agent setup](docs/development/agent-setup.md). Calls are disabled by default; enable `OUTBOUND_CALLS_ENABLED` only after configuring and testing the providers.

Outbound calls are one-at-a-time, manual, and require explicit consent. The agent records opt-outs, never bulk dials, and does not store audio or transcripts. The database does store phone numbers and lead details; use synthetic data for local tests and define retention/access policies before production.
