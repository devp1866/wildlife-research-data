# Wildlife Research Data Management Platform

## Architecture
- `apps/web`: Next.js frontend
- `apps/api`: Node.js Express backend
- `apps/ml-service`: Python FastAPI ML service

## Local Development Setup

### 1. Prerequisites
- Node.js >= 18
- Python >= 3.9
- Redis server running locally or accessible
- Supabase project credentials
- AWS S3 bucket credentials

### 2. Install Dependencies
In the root directory, run:
\`\`\`bash
cd apps/api && npm install
cd ../web && npm install
cd ../ml-service && pip install -r requirements.txt
\`\`\`

### 3. Environment Variables
Copy the \`.env.example\` in each app directory to \`.env\` and fill in the required values.

### 4. Running the Apps
**API:**
\`\`\`bash
cd apps/api
npm run dev
\`\`\`

**Web:**
\`\`\`bash
cd apps/web
npm run dev
\`\`\`

**ML Service:**
\`\`\`bash
cd apps/ml-service
uvicorn app.main:app --reload --port 8000
\`\`\`
