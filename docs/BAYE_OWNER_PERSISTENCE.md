# BAYE OWNER persistent foundation

This change adds the PostgreSQL schema foundation for persistent administrators and durable owner audit events.

## Tables

- `baye_owner_admins`: normalized unique email, SHA-256 credential fingerprint, restricted permission array, active/revoked lifecycle, creator identity, and timestamps.
- `baye_owner_audit`: operational event records with actor, action, target, before/after JSON, optional reason, request ID, and timestamp.

The audit table has database triggers that reject ordinary UPDATE, DELETE, and TRUNCATE statements. Database owners and superusers can still alter or disable these protections; production audit integrity therefore also depends on restricted database credentials, backups, and operational controls.

## Security boundaries

- Admin permissions are restricted by a database CHECK constraint to the explicitly assignable allowlist. They cannot receive owner-only permissions such as `system:manage`, `security:manage`, `admins:manage`, or `deployments:manage`.
- Credentials are represented only by 64-character SHA-256 fingerprints; raw tokens must never be persisted. Credential issuance must use high-entropy random tokens.
- This migration does not create admin login, session handling, invitations, revocation endpoints, audit-writing APIs, or a dashboard.
- The existing OWNER middleware is not yet wired to these tables.
- No payment, user, provider, or deployment action is activated.

## Migration

File: `server/migrations/029_owner_control_plane.sql`

Apply only after reviewing the SQL against the target PostgreSQL version and testing it on a disposable database. It is not run automatically by application startup. Do not apply in production as part of this PR.

## Next implementation step

Add an injected PostgreSQL repository with transaction-safe admin lifecycle and audit append operations, then wire authentication and permission checks to the persisted records. Test database behavior against a real temporary PostgreSQL instance before enabling routes.
