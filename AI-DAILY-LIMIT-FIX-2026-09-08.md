# SabiLinka AI Daily Chat Limit — 2026-09-08

## Implemented
- Every authenticated SabiLinka account gets **20 successful AI chats per Nigeria/Lagos calendar day** by default.
- The limit is configurable with `AI_DAILY_CHAT_LIMIT` and Render is set to `20`.
- AI usage is stored server-side in PostgreSQL (`ai_daily_usage`), so clearing browser storage cannot reset the limit.
- Quota enforcement is atomic per account to prevent concurrent requests from exceeding the daily limit.
- The quota resets automatically at midnight Nigeria time (`Africa/Lagos`).
- Failed OpenAI requests and empty responses return the reserved chat slot so users are not charged a daily chat for an unsuccessful response.
- `/api/ai/usage` reports the authenticated user's remaining daily chats.
- The AI endpoint now requires an authenticated SabiLinka account, tying the limit to the account rather than only an IP/browser.
- The AI panel displays the remaining daily chats and tells signed-out users to log in.
- The existing 30 requests/15 minutes IP/application rate limiter remains in place as an additional abuse-control layer.

## Validation
- `node --check server.js` passed.
- `node --check ai-assistant.js` passed.
- `node --check public/ai-assistant.js` passed.
- Production static checks passed.
- Security checks passed.
- Free-listing payment guard passed.
