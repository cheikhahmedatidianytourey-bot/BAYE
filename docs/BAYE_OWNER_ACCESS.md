# BAYE OWNER access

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

4. In the BAYE gateway Render service, add the environment variable `BAYE_OWNER_TOKEN_SHA256` with only the 64-character hexadecimal fingerprint. Optionally set `BAYE_OWNER_ID` to a stable non-secret owner identifier.
5. Restart/redeploy the gateway after setting the variable.

The raw owner token is supplied only as an HTTP bearer credential to the protected API. It is never stored in the repository or as a Render environment variable.

## Verify access

Call `GET /api/owner/access` with:

```http
Authorization: Bearer YOUR_PRIVATE_OWNER_TOKEN
```

A configured but invalid credential returns `401`. If the owner fingerprint is not configured, the endpoint returns `503`. A successful response confirms the authenticated `owner` principal and its server-defined permissions.

## Permission boundary

The owner role is issued only after the server validates the dedicated owner token fingerprint. A request body, profile field, or ordinary user account cannot grant itself the owner role.

Admin permissions are restricted to an explicit allowlist and cannot include system, deployment, security, or administrator-management privileges. Admin identity storage and assignment workflows must be implemented separately before ordinary admin accounts can authenticate.

This endpoint is an authentication foundation, not a complete owner dashboard. Billing, user-management, provider, deployment, and security actions must each be connected to explicit permission checks and audit records before being exposed.
