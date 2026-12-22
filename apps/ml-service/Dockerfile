# Multi-stage non-root Dockerfile for apps/ml-service (CPU PyTorch + named model cache)
FROM python:3.11-slim AS builder
WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential libgl1 libglib2.0-0 libsndfile1 && \
    rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir \
      torch==2.13.0 torchvision==0.28.0 \
      --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

FROM python:3.11-slim AS runner
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 libsndfile1 curl && \
    rm -rf /var/lib/apt/lists/* && \
    useradd -m -u 10001 mluser

COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV HOME=/home/mluser
ENV HF_HOME=/home/mluser/.cache/huggingface
ENV TORCH_HOME=/home/mluser/.cache/torch

COPY --chown=mluser:mluser app ./app

ARG BAKE_WEIGHTS=0
RUN mkdir -p /home/mluser/.cache/huggingface /home/mluser/.cache/torch && \
    chown -R mluser:mluser /home/mluser/.cache

USER mluser

# Set --build-arg BAKE_WEIGHTS=1 for air-gapped production builds with no outbound egress.
RUN if [ "${BAKE_WEIGHTS}" = "1" ]; then \
      python -c "from app.services.inference import _load_megadetector, _load_speciesnet; _load_megadetector(); _load_speciesnet()"; \
    fi

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
