# G57 — OpenAI provider integration (configuration guide)

## Scope
BAYE's existing provider adapter already supports an explicitly configured fallback provider. G57 documents how to use OpenAI as that fallback while preserving Groq as the current primary provider. This is provider routing through an API, not a BAYE-trained foundation model.

## Configuration (Render Gateway)
Only configure these fallback variables after credentials have been safely created and rotated if previously exposed:
- `AI_FALLBACK_API_KEY`: OpenAI API key (secret; never commit or paste into chat).
- `AI_FALLBACK_API_BASE_URL`: `https://api.openai.com/v1`
- `AI_FALLBACK_MODEL`: an OpenAI API model ID verified as currently available to the account.

Keep the existing Groq variables `AI_API_KEY`, `AI_API_BASE_URL`, and `AI_MODEL` intact. The adapter tries primary first, then fallback when the primary request fails or returns an unusable response. This is fallback routing, not simultaneous model arbitration, and fallback may incur additional API costs.

## Safety and validation
- Do not expose or commit API credentials.
- Use the minimum account/project permissions available.
- Choose and verify model availability, pricing, and rate limits from official OpenAI documentation and the account before enabling.
- Test success, primary outage, fallback outage, invalid credentials, timeout, empty response, malformed response, bounded output, and ensure logs/errors do not expose secrets.
- Do not enable fallback in production until these tests and manual evidence are reviewed.
- No model is described as GPT-4 unless the exact model ID and availability are verified. The original GPT-4 API model is not the recommended default.

## Current evidence
The provider adapter's unit tests cover explicit fallback configuration, primary failure/empty response, provider reporting, malformed responses, timeout/network errors, bounded responses, HTTPS validation, and response-body cancellation. These tests do not prove that an OpenAI account, credentials, model, or production fallback is configured or live.
