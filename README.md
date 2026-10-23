# Wildlife Research Data Management Platform

An institutional, research-grade camera trap data management platform built for ecologists, conservation trusts, and national parks. Combines distributed AI vision (MegaDetector V6 + Google SpeciesNet) with TDWG Camtrap DP compliance, anti-poaching security, and cryptographic ESG biodiversity certification.

## Architecture
- **Web (`apps/web`)**: Next.js 15 (React 19) virtualized dashboard, GIS map analytics, and publication report generator. Runs on `http://localhost:3000`.
- **API (`apps/api`)**: Node.js / Express backend with Redis Bull worker queues, EXIF telemetry extraction, Darwin Core mapping, and SHA-256 ESG provenance engine. Runs on `http://localhost:3001`.
- **ML Service (`apps/ml-service`)**: Python / FastAPI inference server running MegaDetector V6 (Animal, Person, Vehicle) and Google SpeciesNet (10,000+ taxa). Runs on `http://127.0.0.1:8000`.

---

## Key Capabilities

1. **Dual-Stage Computer Vision Pipeline**:
   - **MegaDetector V6**: Real-time bounding box detection for animals, humans, and vehicles.
   - **Google SpeciesNet**: High-confidence taxonomic classification across 10,000+ global wildlife species.
2. **Smart Human Activity Triage**:
   - Automated day/night activity classification distinguishes daytime ranger patrols from off-hour perimeter threats.
   - 1-click triage workflow for field staff verification and threat escalation.
3. **Hardware Telemetry & Sensor Extraction**:
   - Zero-dependency EXIF engine extracts ambient temperature ($^{\circ}\text{C}$ / $^{\circ}\text{F}$), flash trigger, moon phase, and camera trap make/model.
4. **Anti-Poaching Protection & IUCN Red List**:
   - Integrated IUCN Red List conservation statuses (CR, EN, VU, NT, LC).
   - Role-based spatial coordinate obfuscation protects sensitive breeding and denning sites from poachers.
5. **Burst Sequence Clustering (Camtrap DP Standard)**:
   - Groups multi-frame bursts (&le;60s) into unified biological events (30-min independence windows) to prevent double-counting individuals in abundance models.
   - 1-click cluster and undo/reset controls.
6. **Station Fleet Health & Passive Battery Curves**:
   - Zero-IoT monitoring: models passive lithium, alkaline, and NiMH discharge curves based on survey duration and photo volume to predict field servicing needs.
7. **Automated Ecological Reports & ESG Provenance**:
   - Calculates Species Richness ($S$), Shannon-Wiener Entropy ($H'$), and Pielou's Evenness ($J$).
   - Generates circular kernel density 24-hour diel activity charts.
   - SHA-256 sealed ESG & Biodiversity Compliance Certificates aligned with CSRD, TNFD, and nature credit registries.
8. **Interoperable Data Export**:
   - TDWG Camtrap DP 1.0 ZIP packages (GBIF standard).
   - Darwin Core CSV, GIS GeoJSON, Google Earth KML, and publication Excel workbooks.

---

## 1. Prerequisites

Before running the application, ensure you have the following installed:
- **Node.js** (v18 or higher)
- **Python** (v3.9 or higher - tested on v3.12)
- **Redis**: A running Redis server on `127.0.0.1:6379`. (On Windows: WSL `sudo service redis-server start`, or Memurai).
- **Supabase Account**: For Postgres database and authentication.
- **AWS Account**: S3 bucket for media storage.

---

## 2. Environment Variables Setup

You need to create `.env` files in both the Web and API directories. 

### API Environment (`apps/api/.env`)
Create a file at `apps/api/.env`:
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

Open **three separate terminals** to run the services simultaneously:

### Terminal 1: ML Service (Python)
```bash
cd apps/ml-service
python -m venv venv

# Windows:
.\venv\Scripts\activate
# Mac/Linux:
source venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Terminal 2: API Gateway & Worker (Node.js)
```bash
cd apps/api
npm install
npm run dev
```

### Terminal 3: Web Dashboard (Next.js)
```bash
cd apps/web
npm install
npm run dev
```

---

## 4. Workflow

1. Navigate to `http://localhost:3000` and create an account or log in.
2. Create a research project and add camera stations in **Stations**.
3. Upload SD card images in **Explorer** — images are processed asynchronously via Redis Bull queues.
4. Review AI classifications, crop boxes, and human activity in **Review** and **Explorer**.
5. Cluster burst events using **Burst Sequences** in Explorer.
6. Generate publication-ready survey audits and SHA-256 sealed ESG certificates in **Reports**.
7. Export compliant **TDWG Camtrap DP 1.0** packages for GBIF submission.

