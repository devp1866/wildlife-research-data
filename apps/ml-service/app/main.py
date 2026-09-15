"""
main.py — FastAPI application entry point for the Wildlife Research ML Service.
"""

import logging
import os
import torch
from fastapi import FastAPI
from app.routers import detect, classify

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)

logger = logging.getLogger(__name__)

# ── CPU Performance Optimization ──────────────────────────────────────────────
# Set PyTorch to use all available CPU cores for inference.
# This is the most impactful single change for CPU-only machines.
cpu_count = os.cpu_count() or 4
torch.set_num_threads(cpu_count)
torch.set_grad_enabled(False)  # Inference only — disable gradient tracking globally
logger.info(f"PyTorch configured: {cpu_count} CPU threads, gradients disabled")

# Detect CUDA availability once at startup
_HAS_CUDA = torch.cuda.is_available()
_DEVICE = "gpu" if _HAS_CUDA else "cpu"
_RECOMMENDED_CONCURRENCY = int(os.environ.get("ML_CONCURRENCY_OVERRIDE", "3" if _HAS_CUDA else "1"))

logger.info(f"Device: {_DEVICE} | Recommended Bull concurrency: {_RECOMMENDED_CONCURRENCY}")
if _HAS_CUDA:
    logger.info(f"GPU: {torch.cuda.get_device_name(0)}")
# ──────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Wildlife Research ML Service",
    description=(
        "Internal ML microservice providing animal detection (MegaDetector) "
        "and species classification. Not public-facing — called by the "
        "Node.js API worker only."
    ),
    version="0.5.0",
)

# Register routers
app.include_router(detect.router)
app.include_router(classify.router)


@app.get("/health")
def health_check():
    """
    Health-check endpoint.
    Returns service status, detected device (cpu/gpu), and recommended
    Bull queue concurrency for the Node.js worker.
    """
    return {
        "status": "ok",
        "service": "ml-service",
        "version": "0.5.0",
        "device": _DEVICE,
        "cuda_available": _HAS_CUDA,
        "cpu_threads": cpu_count,
        "recommended_concurrency": _RECOMMENDED_CONCURRENCY,
    }
