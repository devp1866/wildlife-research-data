"""
main.py — FastAPI application entry point for the Wildlife Research ML Service.
"""

import logging
from fastapi import FastAPI
from app.routers import detect, classify

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)

app = FastAPI(
    title="Wildlife Research ML Service",
    description=(
        "Internal ML microservice providing animal detection (MegaDetector) "
        "and species classification. Not public-facing — called by the "
        "Node.js API worker only."
    ),
    version="0.4.0",
)

# Register routers
app.include_router(detect.router)
app.include_router(classify.router)


@app.get("/health")
def health_check():
    """Health-check endpoint. Returns ok if the service is running."""
    return {"status": "ok", "service": "ml-service", "version": "0.4.0"}
