# BAYE conversation encryption key rotation

The conversation store supports a versioned keyring. Configure `BAYE_CONVERSATION_ENCRYPTION_KEYS` as JSON:

```json
{
  "activeVersion": 2,
  "keys": { "1": "<base64-32-byte-key-v1>", "2": "<base64-32-byte-key-v2>" }
}
```

Every message stores its key version. AES-256-GCM authenticates account ID, conversation ID, message sequence, and key version as associated data. Reads select the matching retained key; a missing key or failed authentication fails closed.

Rotation: generate a new independent 32-byte key in a trusted secret manager; retain all key versions still used by database rows; add the new key and set activeVersion to it; verify reads and backups in an isolated database. Retire an old key only after a separately reviewed and tested re-encryption migration has rewritten and verified every row using that version and a recoverable backup exists. This PR does not implement bulk re-encryption or authorize key retirement.

The legacy `BAYE_CONVERSATION_ENCRYPTION_KEY` remains supported as version 1. Loss of a required key makes corresponding messages unrecoverable; do not silently replace a lost key.
