"""
classify.py — POST /classify endpoint.

Accepts an image file (multipart) and an optional bounding box.
Crops the image to the bounding box if provided, then runs the
species classifier and returns the top prediction.

CLASSIFIER STATUS — BASELINE:
Uses EfficientNet-B0 pretrained on ImageNet-1K. Returns generic class
labels, NOT wildlife-specific species names. Fine-tuning on project-
specific species is required for production accuracy (see inference.py
and memory.md for details). This endpoint is fully functional for
end-to-end pipeline validation — species labels just need fine-tuning.
"""

import json
import logging
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from typing import Optional
from starlette.concurrency import run_in_threadpool

from app.schemas.detection import ClassifyResponse
from app.services.inference import classify_species, get_model_info

logger = logging.getLogger(__name__)
router = APIRouter()
MAX_UPLOAD_BYTES = 50 * 1024 * 1024


@router.post("/classify", response_model=ClassifyResponse)
async def classify(
    file: UploadFile = File(...),
    box: Optional[str] = Form(None),  # JSON string: {"x1":0.1,"y1":0.1,"x2":0.5,"y2":0.8}
) -> ClassifyResponse:
    """
    Classify the species visible in an image.

    Optionally accepts a bounding box (JSON string) to crop to
    the detected animal region before classification.
    """
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=422,
            detail="Unsupported content type. Use JPEG, PNG, or WEBP."
        )

    # Parse optional bounding box
    parsed_box = None
    if box:
        try:
            parsed_box = json.loads(box)
            required_keys = {"x1", "y1", "x2", "y2"}
            if not required_keys.issubset(parsed_box.keys()):
                raise ValueError("Box must have x1, y1, x2, y2 keys.")
        except (json.JSONDecodeError, ValueError) as e:
            raise HTTPException(status_code=422, detail=f"Invalid bounding box: {e}")

    try:
        image_bytes = await file.read()
        if not image_bytes or len(image_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Image size invalid or exceeds 50 MB limit.")
        result = await run_in_threadpool(classify_species, image_bytes, parsed_box)

        return ClassifyResponse(
            species=result["species"],
            confidence=result["confidence"],
            top5=result["top5"],
            model_info=get_model_info(),
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=422, detail=f"Invalid image data: {str(e)}")
    except Exception as e:
        logger.exception(f"Classification failed: {e}")
        raise HTTPException(status_code=500, detail="Classification failed due to an internal error")
