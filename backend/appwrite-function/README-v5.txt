NURSE 33 API V5 - diagnostic build

This build preserves the V4 API handlers and adds:
- GET /health: confirms the function process is running.
- GET /diagnostics: read-only checks for required environment variables, database access, and the five configured tables.
- Safer error responses with an incident ID and upstream HTTP status; detailed stack information is written only to function logs.

Required environment variables (keep NURSE33_API_KEY and NURSE33_QR_SECRET secret):
NURSE33_ENDPOINT
NURSE33_PROJECT_ID
NURSE33_DATABASE_ID
NURSE33_API_KEY
NURSE33_QR_SECRET

Entrypoint: index.js
Runtime: Node.js 26

Important: this is a diagnostic build, not a production-ready attendance release. QR identity issuance is based on a roster name/ID match and does not prove the person presenting it is the student. Nonce replay consumption and invitation/account provisioning are not implemented. Do not use for real attendance until those controls and the supervisor authentication flow have been completed and tested.
