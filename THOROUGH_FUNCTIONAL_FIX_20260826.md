# SabiLinka Functional Fix Audit — 26 Aug 2026

This build addresses the reported live-account problems instead of only changing the UI.

## Fixed

- Profile photo persistence: dashboard save uses `/api/profile/photo`; server limit increased to 600 KB and crop output is limited to a safe size for the 2 MB JSON body limit.
- Existing worker listings: startup migration reconnects old listings with a missing `owner_user_id` to the verified worker account by matching listing email.
- Professional directory/profile photos: listing and profile queries resolve the worker by owner ID or matching worker email, so photos from another account appear on the listing and profile.
- Professional portfolio: portfolio lookup also supports older listings whose owner ID was missing.
- Chat: conversation creation resolves the worker by owner ID or worker email and repairs the listing owner link. This lets customers start chats and lets workers see those conversations.
- Booking: booking creation resolves the worker by owner ID or worker email and repairs the listing owner link. The worker then appears in `/bookings.html` and receives a notification record.
- Smart Service Finder: results now use the worker fallback and link to the actual `professional.html?id=...` profile route instead of the business route.
- Chat emoji picker: removed the emoji-picker control and picker UI from the chat composer.
- Service worker: cache version bumped and the relevant feature scripts were added to the new cache so stale JavaScript is discarded after deployment.
- Work photos remain limited to a maximum of 3.

## Verification

- Node syntax checks passed for server and changed client scripts.
- Production static checks passed: 37 HTML pages, 22 popular states, dynamic worker categories, logo and JS syntax.
- Local HTML asset/reference audit: 0 broken local references.
- Emoji picker references: 0 in public files.
- ZIP integrity checked after packaging.

## Deployment note

The live Render deployment must be redeployed from this ZIP. The startup database repair runs when the new server starts, so old listings with missing owner links are repaired automatically.
