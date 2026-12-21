# Contributing

## Prerequisites

- **Node.js** `>= 20`
- **Python** `>= 3.11`
- **Docker** & **Supabase CLI** (for local full-stack runs and DB migrations)

## Workflow

1. Copy `.env.example` to `.env` (never commit real secrets).
2. Install dependencies:
   - `npm ci` in `apps/api` and `apps/web`
   - Python CPU PyTorch + `pip install -r apps/ml-service/requirements.txt`
3. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).
4. **Database changes:** add a new timestamped, additive, idempotent migration in `supabase/migrations/`. Never edit previously applied migrations.
5. **Location privacy:** all sensitive coordinate redaction MUST flow through `apps/api/src/services/location-privacy.service.ts`. Never add ad-hoc coordinate rounding or client-side redaction.
6. **Before opening a PR**, ensure:
   - `npm run typecheck`
   - `npm run test:coverage` (API >= 70% on security-critical modules)
   - `npm run test --workspace=web`
   - `ruff check app tests && pytest` inside `apps/ml-service`
