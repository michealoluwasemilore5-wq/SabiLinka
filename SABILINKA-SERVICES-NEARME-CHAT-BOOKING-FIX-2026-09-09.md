# SabiLinka Services / Near Me / Chat / Booking Fix — 2026-09-09

## Fixed
- Services directory no longer waits for category/state API calls before loading providers.
- Services provider request uses the shared `/api/services` endpoint and has a single bounded API timeout.
- Near Me no longer forces a full page reload; it updates the directory in place with latitude/longitude filters.
- Near Me preserves category/state/urgent/available-now filters.
- Provider listings remain visible by default; location is optional.
- Chat accepts active `free_launch` listings and resolves the listing owner even when the account role is not `worker`.
- Booking resolves an active listing's owner by `owner_user_id` or listing email without requiring the user role to be `worker`.
- Public profile/listing resolution already supports owner-linked accounts and remains compatible with these fixes.

## Validation
- `node --check server.js`
- `node --check public/app.js`
- `node --check public/growth.js`
- root/public services pages updated consistently.
