# BAYE OWNER persistent administrator access

This layer builds on the OWNER credential and the PostgreSQL tables introduced by migration 029.

## Storage configuration
- Set DATABASE_URL on the gateway to a restricted PostgreSQL application role.
- Apply migrations through the reviewed migration process; the server never runs migrations automatically.
- The role needs only the table privileges required by the admin registry and audit insert path. Do not use a database superuser for the application.
- Without DATABASE_URL, administrator endpoints fail closed with HTTP 503.

## Owner-only administrator management
All management routes require the independently verified OWNER bearer credential:
- GET /api/owner/admins: list up to 200 administrators; credential hashes are never returned.
- POST /api/owner/admins: create an administrator with displayName, email, and an explicit allowlisted permissions array.
- DELETE /api/owner/admins/:id: revoke an administrator; an optional reason is recorded.

The create route generates a 256-bit random bearer credential. Only its SHA-256 fingerprint is stored. The raw credential is returned once and must be delivered securely to its intended administrator. It must not be pasted into issues, logs, or source control.

Administrator permissions are limited to the allowlist enforced in both application code and PostgreSQL. Owner-only capabilities such as security, system, deployment, and administrator management are not assignable.

## Administrator authentication
- GET /api/owner/admin/access accepts the administrator bearer credential.
- Each request checks the credential fingerprint against an active database row and updates last_used_at.
- Revocation takes effect on the next authenticated request.
- The verified principal is created server-side from the active database row; client-supplied roles and permissions are ignored.

This is token-based authentication, not a browser session system. Credentials do not yet have automatic expiry, refresh, invitation delivery, password reset, or session management. Those must be added before broad production use.

## Audit guarantees and limits
Administrator creation and revocation write their audit event in the same database transaction as the corresponding registry change. Failed transactions roll back both changes. Credentials and credential hashes are excluded from audit payloads.

The audit table triggers reject ordinary UPDATE, DELETE, and TRUNCATE operations. A database owner or superuser can still alter schema or disable triggers. Use a dedicated restricted application role, separate migration credentials, backups, and operational monitoring.

## Current scope
This change adds the persistent admin token authentication path and owner-controlled create/list/revoke endpoints. It does not add the owner dashboard or grant administrators access to billing, user support, providers, or deployment actions. Such routes must each enforce hasBayePermission and write audit events before being exposed. No payment or deployment action is enabled by this change.