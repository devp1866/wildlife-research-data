# Supabase Migrations Layout

All schema changes are tracked strictly as timestamped, additive, idempotent SQL migrations in `supabase/migrations/`.

- Duplicate legacy numbering (`007_phase7_concurrency.sql` and `007_phase7_5_permissions.sql`) was resolved cleanly via timestamp ordering (`20260101000700` then `20260101000750`).
- Legacy consolidated script `apps/api/src/db/fresh_setup.sql`, `apps/api/src/db/reset_database.sql`, and `apps/api/src/db/migrations/` were removed to keep `supabase/migrations/` as the single source of truth (historical copies remain available via `git show a8a3706:...`).

## Local Workflow (requires Docker + Supabase CLI)

```bash
supabase start
npm run db:migrate
npm run db:reset
```
