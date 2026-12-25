# BAYE OWNER access and authorization

BAYE OWNER uses a private passphrase to create a short-lived server-side session. The passphrase is never sent to browser storage, committed to Git, or configured in plaintext on Render.

## Configure the owner passphrase verifier

1. Choose a unique passphrase of at least 32 UTF-8 bytes. Do not share it in chat, issues, source files, or screenshots.
2. On a trusted device with Node.js, check out this branch and run the local verifier generator. In Termux, from the repository directory:

   ```sh
   read -r -s -p "Phrase secrète OWNER : " BAYE_OWNER_PHRASE; echo
   printf '%s' "$BAYE_OWNER_PHRASE" | node scripts/generate-owner-passphrase-hash.js
   unset BAYE_OWNER_PHRASE
   ```

3. Copy only the generated `scrypt$16384$8$1$...` verifier output. It is not the passphrase.
4. Configure Render environment variable `BAYE_OWNER_PASSPHRASE_SCRYPT` with that verifier. Keep `BAYE_OWNER_ID` optional. Do not remove the previous `BAYE_OWNER_TOKEN_SHA256` variable during this branch's validation.
5. The new variable must not be added to frontend code or committed to Git. Render changes and deployment are intentionally outside this branch-only implementation step.

## Login and sessions

- The frontend sends the passphrase only to `POST /api/owner/session` over HTTPS.
- The server verifies it with scrypt and a per-verifier random salt.
- A successful login returns a cryptographically random bearer session token.
- OWNER sessions are held only in server memory and expire after 15 minutes. A server restart invalidates all sessions.
- Login attempts are limited to five per 15-minute window per client IP.
- All OWNER access, administrator, and audit routes require the short-lived session bearer token.
- `DELETE /api/owner/session` requires the active session bearer token and immediately revokes that session on the server.
- The dashboard calls the revocation endpoint when closing a session. If the network call fails, local credentials are cleared, but server-side revocation is not confirmed; the session then remains valid only until expiry or server restart.
- If login succeeds but a subsequent dashboard initialization request fails, the frontend attempts to revoke the temporary session.
- Invalid credentials, revoked sessions, and expired sessions fail closed. The passphrase itself is not logged or persisted.

## Validation and migration safety

- Run `npm test` and `npm run build` on this branch before considering deployment.
- Confirm valid phrase login, invalid phrase rejection, missing configuration, malformed/expired session rejection, and owner permission checks.
- Confirm administrator creation/revocation and audit routes still require the verified owner session.
- Do not remove the legacy Render verifier or change production configuration until the new branch has been reviewed and explicitly approved for deployment.
