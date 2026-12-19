# BAYE OWNER access and authorization

BAYE OWNER is the protected top-level role. Its credential is independent from monitoring, memory, and task-queue credentials.

## Configure the owner credential

1. Generate a private token on a trusted device. In Termux:

   ```sh
   openssl rand -hex 32
   ```

2. Keep the generated token private. Do not commit it, paste it into issues, or send it in chat.
3. Calculate its SHA-256 fingerprint locally:

   ```sh
   printf '%s' 'PASTE_TOKEN_LOCALLY' | sha256sum
   ```

4. In the BAYE gateway Render service, add `BAYE_OWNER_TOKEN_SHA256` with only the 64-character hexadecimal fingerprint. Optionally set `BAYE_OWNER_ID` to a stable non-secret owner identifier.
5. Restart/redeploy the gateway after setting the variable.

The raw owner token is supplied only as an HTTP bearer credential. It is never stored in the repository or as a Render environment variable.

## Authentication and authorization

- `createOwnerAuthenticator` fails closed with `503` when the owner fingerprint is not configured.
- An invalid bearer credential receives `401`.
- A valid credential attaches a server-verified `req.bayePrincipal`.
- `requireBayePermission(permission)` checks the authenticated principal and returns `403` when the permission is absent.
- Owner permissions are defined by the server allowlist in `server/owner-access.js`; request bodies and profile fields cannot grant the owner role.

## Current scope and remaining work

The owner access endpoint confirms identity and lists the owner's permission set. The authorization middleware is the foundation for protecting future owner-only routes.

This is **not yet a complete owner dashboard**. Persistent administrator identities, admin invitation/revocation, billing and plan mutation endpoints, user-management actions, provider/deployment controls, and durable owner audit events must each be implemented with explicit permission checks, database transactions, and tests before being exposed. No payment, account, provider, or deployment action is activated by this foundation.
