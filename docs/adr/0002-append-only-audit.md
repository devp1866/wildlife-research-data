# ADR-0002: Append-Only Hash-Chained Audit Trail & Ed25519 Signed Exports

- **Status:** Accepted
- **Context:** Previous certificates used an unkeyed SHA-256 hash, omitted audit and media hashes, were not persisted, and used overstated regulatory language. `sighting_audit_logs` allowed updates and cascaded deletes from `sightings`.
- **Decision:** Make `sighting_audit_logs` append-only via `BEFORE INSERT` SHA-256 chaining serialized by `pg_advisory_xact_lock`, `BEFORE UPDATE` unconditional rejection, and `BEFORE DELETE` rejection unless transaction-local `app.allow_audit_purge='on'` (set solely by `delete_project_cascade_rpc`). Drop sighting/user FK constraints and stop persisting emails in audit rows so both deletion snapshots and GDPR erasure work. Persist Ed25519-signed RFC 8785 canonical JSON export certificates in `provenance_certificates` with public key published at `/.well-known/cert-public-key` and verification endpoint at `POST /api/certificates/verify`.
- **Consequences:** Honest, independently verifiable integrity exports ("Integrity-checked, digitally signed data export. Not a regulatory attestation.").
