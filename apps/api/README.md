# API

Express API for the lead console and Exotel call control. Lead and call records use the Prisma schema in `database/prisma`. Browser routes require `Authorization: Bearer <ADMIN_TOKEN>`; gateway-only routes use `SERVICE_TOKEN`.

Outbound calls are disabled unless `OUTBOUND_CALLS_ENABLED=true`, and are limited to one confirmed, opted-in lead per request. Keep the API private; the single admin token is a local MVP gate, not production identity management.
