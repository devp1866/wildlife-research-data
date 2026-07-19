# Wildlife Research Data Management Platform

A full-stack monorepo for wildlife research, providing an interface to upload camera trap images, manage projects, and automatically classify species using ML (MegaDetector + SpeciesNet).

## Architecture
- **Web (`apps/web`)**: Next.js (React) frontend. Runs on `http://localhost:3000`.
- **API (`apps/api`)**: Node.js / Express backend with a Bull worker queue. Runs on `http://localhost:3001`.
- **ML Service (`apps/ml-service`)**: Python / FastAPI inference server running YOLOv5 MegaDetector and Google SpeciesNet. Runs on `http://127.0.0.1:8000`.

---

## 1. Prerequisites

Before running the application, ensure you have the following installed:
- **Node.js** (v18 or higher)
- **Python** (v3.9 or higher - tested on v3.12)
- **Redis**: A running Redis server on `127.0.0.1:6379`. (On Windows, you can use WSL to run `sudo apt install redis-server && redis-server`, or install Memurai).
- **Supabase Account**: For Postgres database and authentication.
- **AWS Account**: S3 bucket for media storage.

---

## 2. Environment Variables Setup

You need to create `.env` files in both the Web and API directories. 

### API Environment (`apps/api/.env`)
Create a file at `apps/api/.env` and fill it with your credentials:
```env
PORT=3001
SUPABASE_URL="https://your-project.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="your-supabase-service-role-key"
AWS_REGION="your-aws-region"
AWS_ACCESS_KEY_ID="your-aws-access-key"
AWS_SECRET_ACCESS_KEY="your-aws-secret-key"
AWS_S3_BUCKET_NAME="your-bucket-name"
REDIS_URL="redis://127.0.0.1:6379"
JWT_SECRET="your-jwt-secret"
ML_SERVICE_URL="http://127.0.0.1:8000"
```

### Web Environment (`apps/web/.env`)
Create a file at `apps/web/.env`:
```env
NEXT_PUBLIC_SUPABASE_URL="https://your-project.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="your-supabase-anon-key"
NEXT_PUBLIC_API_URL="http://localhost:3001/api"
```

---

## 3. Installation & Running the Services

You will need to open **three separate terminals** to run the three services simultaneously. 

### Terminal 1: ML Service (Python)
The ML service uses PyTorch, MegaDetector, and SpeciesNet. It is highly recommended to use a virtual environment.
**Important:** The required dependencies include `ultralytics` and `numpy==1.26.4` (for YOLOv5 compatibility).

```bash
cd apps/ml-service

# Create and activate a virtual environment
python -m venv venv
# On Windows:
.\venv\Scripts\activate
# On Mac/Linux:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Start the FastAPI server
uvicorn app.main:app --host 127.0.0.1 --port 8000
```
> **Note:** The first time you upload an image, the ML service will automatically download the MegaDetector model and the Google SpeciesNet weights (~350MB). This might take a minute, so don't be alarmed if the first inference takes a while.

### Terminal 2: API & Worker (Node.js)
This runs both the Express API Gateway and the Bull background worker that processes image queues.

```bash
cd apps/api
npm install
npm run dev
```
> **Note:** If you see a warning like `[Redis] Connection warning: ECONNREFUSED ::1:6379`, this is harmless. Node is simply trying to connect to Redis over IPv6 before falling back to IPv4 (`127.0.0.1`).

### Terminal 3: Web Client (Next.js)
This runs the frontend React application.

```bash
cd apps/web
npm install
npm run dev
```

---

## 4. Usage

1. Open your browser and go to `http://localhost:3000`.
2. Ensure you have a project created in the database.
3. Navigate to the **Explorer** page to upload your camera trap images.
4. Uploaded images will be sent to the API, stored in AWS S3, and queued in Redis.
5. The API worker will pull from Redis, send the image to the ML service for detection and classification, and store the species result back in Supabase.
6. Check the **Needs Review** tab to verify the AI's classification!
