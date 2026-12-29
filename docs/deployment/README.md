# Deployment

## Phone agent on one server

You need a Linux server with Docker Compose, ports 80 and 443 open, and a domain whose DNS points at the server.

1. Clone the repository on the server and copy `.env.example` to `.env`.
2. Set `PUBLIC_DOMAIN`, a URL-safe `POSTGRES_PASSWORD`, and different random values of at least 32 characters for `ADMIN_TOKEN`, `SERVICE_TOKEN`, and `EXOTEL_STATUS_TOKEN`.
3. Set `OPENAI_API_KEY`, the Exotel values, and `EXOTEL_STREAM_USERNAME` / `EXOTEL_STREAM_PASSWORD`. Leave `OUTBOUND_CALLS_ENABLED=false`.
4. Run `npm run deploy`, or without Node.js on the server:

   ```sh
   docker compose --env-file .env -f infrastructure/docker/compose.production.yaml up -d --build
   ```

This starts PostgreSQL, applies migrations, and serves everything on the one domain through Caddy, which obtains the HTTPS certificate:

| Address | Purpose |
| --- | --- |
| `https://<domain>/` | Web console |
| `https://<domain>/api/health` | Health check |
| `wss://<domain>/media?sample-rate=24000&direction=inbound` | Exotel Voicebot URL (use `direction=outbound` in the outbound flow) |

Then follow [Exotel flows and the first live test](../development/agent-setup.md#exotel-flows). Run the deploy command again after changing `.env` or updating the code.

Back up the `postgres` volume, and read the production limits in the agent setup guide before handling customer data: the console has a single shared admin token.

## Browser voice app

See [poeage-voice-agent](../../poeage-voice-agent/README.md#deploy-for-free) for the Firebase deployment.
