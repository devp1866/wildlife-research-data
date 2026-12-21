# ADR-0001: Keyed HMAC-SHA256 Location Privacy & Permission Gate

- **Status:** Accepted
- **Context:** The legacy `obfuscateCoords()` helper derived offsets from an unkeyed hash of the public sighting ID, making it trivially reversible.
- **Decision:** Centralize all redaction in `apps/api/src/services/location-privacy.service.ts` using HMAC-SHA256 keyed with `OBFUSCATION_SECRET` (>= 32 bytes; production refuses startup without it) projecting into a configurable 2–5 km annulus. Drive sensitivity from `species.is_sensitive` (`true` by default for `CR`, `EN`, `VU`) plus per-project overrides, and gate exact coordinates on permission `view_precise_location`. Expand bbox queries for restricted callers and coarsen certificate bounding boxes.
- **Consequences:** Deterministic per sighting/camera, non-reversible without secret, safe against bbox oracle probing. Rotating `OBFUSCATION_SECRET` shifts all fuzzed locations.
