# Supabase Migrations Layout

All schema changes are tracked strictly as timestamped, additive, idempotent SQL migrations in `supabase/migrations/`.

- Duplicate legacy numbering (`007_phase7_concurrency.sql` and `007_phase7_5_permissions.sql`) was resolved cleanly via timestamp ordering (`20260101000700` then `20260101000750`).
- Legacy consolidated script `apps/api/src/db/fresh_setup.sql` was retired to prevent schema drift (historical copy remains available via `git show a8a3706:apps/api/src/db/fresh_setup.sql` for upgrade-path testing).
- Legacy copies in `apps/api/src/db/migrations/` are kept untouched for historical reference.

## Local Workflow (requires Docker + Supabase CLI)

```bash
supabase start
npm run db:migrate
npm run db:reset
```
