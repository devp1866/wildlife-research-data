from pydantic import BaseModel


class BoundingBox(BaseModel):
    """Normalized bounding box in [x1, y1, x2, y2] format (0.0-1.0)."""

    x1: float
    y1: float
    x2: float
    y2: float
    confidence: float
    category: str | None = "animal"


class HumanActivityInfo(BaseModel):
    """Details for detected human or vehicle presence."""

    detected: bool = False
    type: str | None = None  # "person" | "vehicle" | "both"
    person_count: int = 0
    vehicle_count: int = 0
    max_confidence: float = 0.0
    boxes: list[BoundingBox] | None = None


class DetectorModelInfo(BaseModel):
    """Provenance metadata for the object detector model."""

    name: str
    version: str
    weights_sha256: str | None = None


class ClassifierModelInfo(BaseModel):
    """Provenance metadata for the species classifier model."""

    name: str
    version: str


class ModelInfo(BaseModel):
    """Combined model provenance returned alongside ML inference results."""

    detector: DetectorModelInfo
    classifier: ClassifierModelInfo


class DetectResponse(BaseModel):
    """Response from the /detect endpoint."""

    animal_detected: bool
    max_confidence: float
    boxes: list[BoundingBox]
    human_activity: HumanActivityInfo | None = None
    model_info: ModelInfo | None = None


class ClassifyResponse(BaseModel):
    """Response from the /classify endpoint."""

    species: str
    confidence: float
    top5: list[dict]
    model_info: ModelInfo | None = None


class AnalyzeResponse(BaseModel):
    """Unified single-hop response combining detection and classification."""

    animal_detected: bool
    max_confidence: float
    boxes: list[BoundingBox]
    human_activity: HumanActivityInfo | None = None
    classification: ClassifyResponse | None = None
    inference_time_ms: float
    model_info: ModelInfo | None = None
