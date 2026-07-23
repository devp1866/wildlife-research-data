# Wildlife Research — API Gateway

This is the Express.js API Gateway for the Wildlife Research Data Management Platform. It serves as the bridge between the frontend web application, the PostgreSQL database (Supabase), and the Python ML Service.

## Tech Stack
- **Framework**: Express.js (TypeScript)
- **Database**: PostgreSQL (via standard `pg` client / Supabase)
- **Queues**: BullMQ (Redis-backed) for asynchronous ML processing
- **Storage**: AWS S3 (via `@aws-sdk/client-s3`)

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure Environment Variables:
   Create a `.env` file in the root of `apps/api`:
   ```env
   PORT=3001
   DATABASE_URL=your_postgres_connection_string
   SUPABASE_URL=your_supabase_url
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   REDIS_URL=redis://localhost:6379
   AWS_REGION=your_aws_region
   AWS_ACCESS_KEY_ID=your_access_key
   AWS_SECRET_ACCESS_KEY=your_secret_key
   AWS_S3_BUCKET=your_s3_bucket
   ML_SERVICE_URL=http://localhost:8000
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```

## Key Services
- **Auth & RBAC**: Implements custom JWT verification and Role-Based Access Control (`project_members`).
- **Upload Pipeline**: Handles large multipart/form-data uploads via `multer`, pushing to AWS S3, and queuing jobs for ML.
- **BullMQ Workers**: Consumes job queues to communicate with the FastAPI `ml-service` for animal detection and species classification, retrying on failure.
- **Project & Sighting Management**: CRUD endpoints for organizations, projects, folders, sightings, and tags.

## Scripts
- `npm run dev`: Start API in watch mode via `tsx`.
- `npm run build`: Compile TypeScript to `dist/`.
- `npm start`: Run compiled output.
