from pydantic import BaseModel
from typing import List, Optional


class BoundingBox(BaseModel):
    """Normalized bounding box in [x1, y1, x2, y2] format (0.0–1.0)."""
    x1: float
    y1: float
    x2: float
    y2: float
    confidence: float


class DetectResponse(BaseModel):
    """Response from the /detect endpoint."""
    animal_detected: bool
    # Highest single detection confidence (0.0 if nothing detected)
    max_confidence: float
    # All boxes above threshold; empty if nothing detected
    boxes: List[BoundingBox]


class ClassifyResponse(BaseModel):
    """Response from the /classify endpoint."""
    species: str
    confidence: float
    # Top-5 guesses for transparency
    top5: List[dict]
