# SabiLinka AI + Professional Marketplace Upgrade — 2026-09-05

## Added
- Site-wide SabiLinka AI assistant available from every HTML page.
- Dedicated `/ai.html` AI assistant page.
- Server-side `/api/ai/chat` endpoint using the OpenAI Responses API.
- Default AI model: `gpt-5.6-luna` (override with `OPENAI_MODEL`).
- AI rate limiting (30 requests / 15 minutes per IP bucket, in addition to the API limiter).
- AI receives only the current page, a small service-health snapshot, and the user's typed conversation context.
- API key stays server-side and is never sent to browser JavaScript.
- Safe navigation actions for finding services, posting jobs, listing businesses, dashboard, Trust & Safety and human support.
- AI troubleshooting guidance for common website problems.
- AI safety rules: never request passwords/OTPs/card details/API keys; no false claims of completed payments, refunds, account changes or approvals.
- Public listing cards now show `Available now` when a provider has a current availability window configured.
- Public detail pages show verification/availability/rating trust signals.
- Homepage AI customer-care section.
- FAQ/privacy/cookie disclosures for AI assistance.

## Existing marketplace capabilities surfaced by the upgrade
- Business listing and approval flow
- Service requests and quotes
- Reviews and ratings
- Favourites
- Availability schedules
- Reporting and Trust & Safety
- Analytics for listing owners
- Booking and chat flows
- Dashboard and account management

## Render environment variables
Add these to the server service Environment settings:

`OPENAI_API_KEY` = your OpenAI API key

`OPENAI_MODEL` = `gpt-5.6-luna` (optional; this is already the default)

Never put `OPENAI_API_KEY` in HTML, frontend JavaScript, GitHub, or a public `.env` file.

## Important behavior
The AI is a customer-care and website assistant. It can explain and direct users to platform actions. Security-sensitive or consequential actions still happen through the normal authenticated SabiLinka UI and require user confirmation; the AI does not pretend to have performed them.
