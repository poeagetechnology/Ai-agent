# Prisma

The Prisma schema is the source of truth for relational data. Keep migration history under `database/prisma/migrations` using Prisma's migration tooling; do not maintain a separate top-level migrations directory.

The schema defines `Lead` and `Call`. Use `npm run db:migrate` in development and `npm run db:deploy` to apply existing migrations elsewhere.
