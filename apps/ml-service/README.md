# Wildlife Research — ML Service

FastAPI microservice providing animal detection (MegaDetector v5) and
species classification (EfficientNet-B0 baseline) for the Wildlife Research
Data Management Platform.

> **Internal service only.** This is not public-facing. It is called
> exclusively by the Node.js API worker (`apps/api/src/jobs/detect-species.worker.ts`).

---

## Prerequisites

- Python 3.10 or later (tested on 3.12.4)
- Internet access for initial model weight download

---

## 1. Create the Virtual Environment

**Windows (PowerShell):**
```powershell
cd apps/ml-service
python -m venv venv
.\venv\Scripts\Activate.ps1
```

**macOS / Linux (bash/zsh):**
```bash
cd apps/ml-service
python -m venv venv
source venv/bin/activate
```

---

## 2. Install Dependencies

Install CPU-only PyTorch first (prevents downloading the much larger CUDA build):

```bash
pip install torch==2.3.1+cpu torchvision==0.18.1+cpu \
    --index-url https://download.pytorch.org/whl/cpu
```

Then install the remaining dependencies:

```bash
pip install -r requirements.txt
```

> **Note:** `requirements.txt` intentionally lists exact pinned versions for
> reproducibility. Do not loosen version constraints without testing.

---

## 3. Download MegaDetector Weights

MegaDetector weights are **NOT** included in git (they are large binary files,
covered by `.gitignore` via `*.pt`). Download them from the official Microsoft
CameraTraps release:

```bash
# From inside apps/ml-service/
mkdir -p app/models/megadetector

# Download MDv5a (recommended — best accuracy on camera-trap images)
curl -L -o app/models/megadetector/MDv5a.pt \
  "https://github.com/microsoft/CameraTraps/releases/download/v5.0/md_v5a.0.0.pt"
```

**Alternative (PowerShell on Windows):**
```powershell
New-Item -ItemType Directory -Path "app\models\megadetector" -Force
Invoke-WebRequest -Uri "https://github.com/microsoft/CameraTraps/releases/download/v5.0/md_v5a.0.0.pt" `
  -OutFile "app\models\megadetector\MDv5a.pt"
```

After download, confirm the file exists:
```
apps/ml-service/app/models/megadetector/MDv5a.pt   (~675 MB)
```

> The species classifier (EfficientNet-B0) downloads its weights automatically
> from HuggingFace/PyPI on first startup via `timm`. No manual step needed.

---

## 4. Start the Service

```bash
# With venv activated:
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The service will be available at `http://localhost:8000`.
API docs: `http://localhost:8000/docs`

---

## 5. Endpoints

| Method | Path        | Description |
|--------|-------------|-------------|
| GET    | `/health`   | Health check |
| POST   | `/detect`   | Run MegaDetector on an uploaded image |
| POST   | `/classify` | Classify species in an uploaded image (optionally cropped) |

---

## 6. Model Status

| Model | Status | Notes |
|-------|--------|-------|
| MegaDetector v5a | ✅ Production | Official Microsoft/CameraTraps release (~675 MB, manual download) |
| SpeciesNet classifier | ✅ Production-grade | Official Google classifier (github.com/google/cameratrapai). 2,000+ wildlife species. Weights download automatically from HuggingFace on first use. |

**Pipeline:** MegaDetector detects animals and provides bounding boxes.
SpeciesNet then classifies the cropped animal region for species identification.
This is the state-of-the-art pipeline for camera trap analysis.

---

## 7. Environment Variables

Create an `.env` file in `apps/ml-service/` if needed:

```env
# No required environment variables for Phase 4 MVP
# Future: confidence thresholds, country code for SpeciesNet geo-filtering
```
