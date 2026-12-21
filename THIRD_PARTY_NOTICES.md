# Third-Party Notices

This project incorporates open-source software and interacts with third-party ML packages. License values below were verified from installed package metadata (`pip show` / `importlib.metadata` and `package.json`).

## Machine Learning Service (`apps/ml-service`)

| Package | Version | License (Verified Source) | Notes |
| :--- | :--- | :--- | :--- |
| `PytorchWildlife` | `1.3.0` | **MIT** (`PytorchWildlife` package metadata) | Microsoft CameraTraps framework wrapping MegaDetector V6 (`MDV6-yolov10-e`). Verify model-weight terms separately for downstream commercial redistribution of downloaded weights. |
| `speciesnet` | `5.0.5` | **Apache-2.0** (`speciesnet-5.0.5.dist-info/METADATA` & `LICENSE`) | Google Camera Traps AI (`google/cameratrapai`). Model weights are downloaded separately from Kaggle/HuggingFace; review the upstream model card terms before redistributing weights. |
| `fastapi` | `0.140.0` | MIT | Web framework |
| `uvicorn` | `0.30.1` | BSD-3-Clause | ASGI server |
| `pydantic` | `2.13.4` | MIT | Data validation |
| `Pillow` | `10.3.0` | HPND | Image processing |
| `numpy` | `1.26.4` | BSD-3-Clause | Numerical computing |
| `opencv-python` | `4.11.0.86` | Apache-2.0 | Computer vision |
| `scipy` | `1.13.1` | BSD-3-Clause | Scientific computing |
| `torch` / `torchvision` | `2.13.0` / `0.28.0` | BSD-3-Clause | Deep learning runtime (CPU wheel in Docker) |

> **Weight Licenses Note:** Model weights for MegaDetector V6 and SpeciesNet are NOT vendored into this repository; they are downloaded at runtime into a named Docker volume. Before bundling or commercially redistributing model weights, consult the exact upstream model cards published by Microsoft (`microsoft/CameraTraps`) and Google (`google/cameratrapai` / Kaggle Models).

## Node.js API (`apps/api`) & Web (`apps/web`)

Core dependencies include Express (MIT), BullMQ (MIT), `ioredis` (MIT), `sharp` (Apache-2.0), `exifr` (MIT), `luxon` (MIT), `suncalc` (BSD-2-Clause), `zod` (MIT), `pino` (MIT), `prom-client` (Apache-2.0), Next.js `^16.4.6` (MIT), React `19.2.4` (MIT), Leaflet `^1.9.4` (BSD-2-Clause), `@supabase/supabase-js` (MIT), `@aws-sdk/*` (Apache-2.0), `exceljs` (MIT), and `canonicalize` (Apache-2.0).

Run `npm ls --all` in `apps/api` and `apps/web` for the full transitive dependency tree.
