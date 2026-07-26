# Wildlife Research — ML Service

FastAPI microservice providing animal detection (**MegaDetector V6**) and
species classification (**SpeciesNet**) for the Wildlife Research Data Management Platform.

> **Internal service only.** This is not public-facing. It is called
> exclusively by the Node.js API worker (`apps/api/src/jobs/detect-species.worker.ts`).

---

## Prerequisites

- Python 3.10 or later (tested on 3.12.4)
- Internet access for initial model weight downloads (both models auto-download on first startup)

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

> **No manual model download required.** Both MegaDetector V6 and SpeciesNet
> download their weights automatically from HuggingFace on first startup.

---

## 3. Start the Service

```bash
# With venv activated:
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The service will be available at `http://localhost:8000`.
API docs: `http://localhost:8000/docs`

**On first startup**, the service will automatically download:
- **MegaDetector V6** weights (~70 MB) — cached to `~/.cache/PytorchWildlife/`
- **SpeciesNet** weights — cached to `~/.cache/huggingface/`

Subsequent starts are instant (cached weights are reused).

---

## 4. Endpoints

| Method | Path        | Description |
|--------|-------------|-------------|
| GET    | `/health`   | Health check |
| POST   | `/detect`   | Run MegaDetector V6 on an uploaded image |
| POST   | `/classify` | Classify species in an uploaded image (optionally cropped) |

---

## 5. Model Status

| Model | Version | Status | Notes |
|-------|---------|--------|-------|
| MegaDetector | **V6** (MDV6b) | ✅ Production | Microsoft/PytorchWildlife. ~70 MB. **Auto-downloads on first use.** +12% recall vs V5. |
| SpeciesNet classifier | Latest | ✅ Production-grade | Google/cameratrapai. 2,000+ wildlife species. Auto-downloads from HuggingFace. |

**Pipeline:** MegaDetector V6 detects animals and provides bounding boxes.
SpeciesNet then classifies the cropped animal region for species identification.
This is the state-of-the-art pipeline for camera trap analysis.

---

## 6. MegaDetector V6 vs V5 — Why Upgrade?

| | MDv5a (legacy) | MDv6b (current) |
|---|---|---|
| Size | ~675 MB (manual download) | ~70 MB (auto-download) |
| Architecture | YOLOv5 (2020) | YOLOv10 (modern) |
| Animal recall | Baseline | **+12% higher** |
| Inference speed | Baseline | **~5× faster** |
| Setup | Manual `.pt` file required | Automatic via HuggingFace |
| Maintenance | Legacy | Actively developed |

---

## 7. Environment Variables

Create an `.env` file in `apps/ml-service/` if needed:

```env
# No required environment variables for current phase
# Future: country code for SpeciesNet geo-filtering
```
