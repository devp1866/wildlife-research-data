from pydantic import BaseModel
from typing import List, Optional


class BoundingBox(BaseModel):
    """Normalized bounding box in [x1, y1, x2, y2] format (0.0–1.0)."""
    x1: float
    y1: float
    x2: float
    y2: float
    confidence: float
    category: Optional[str] = "animal"


class HumanActivityInfo(BaseModel):
    """Details for detected human or vehicle presence."""
    detected: bool = False
    type: Optional[str] = None  # "person" | "vehicle" | "both"
    person_count: int = 0
    vehicle_count: int = 0
    max_confidence: float = 0.0
    boxes: Optional[List[BoundingBox]] = None


class DetectResponse(BaseModel):
    """Response from the /detect endpoint."""
    animal_detected: bool
    # Highest single detection confidence (0.0 if nothing detected)
    max_confidence: float
    # All boxes above threshold (animal, person, vehicle)
    boxes: List[BoundingBox]
    human_activity: Optional[HumanActivityInfo] = None


class ClassifyResponse(BaseModel):
    """Response from the /classify endpoint."""
    species: str
    confidence: float
    # Top-5 guesses for transparency
    top5: List[dict]


class AnalyzeResponse(BaseModel):
    """Unified single-hop response combining detection and classification."""
    animal_detected: bool
    max_confidence: float
    boxes: List[BoundingBox]
    human_activity: Optional[HumanActivityInfo] = None
    classification: Optional[ClassifyResponse] = None
    inference_time_ms: float
