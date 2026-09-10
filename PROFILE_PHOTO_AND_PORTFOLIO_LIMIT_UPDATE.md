# SabiLinka Profile Photo + Portfolio Update

## Profile photos
- Professionals can upload an optional profile photo during account registration.
- Any logged-in user can add, replace, or remove their profile photo from Dashboard.
- JPG, PNG and WebP are accepted; the client compresses images and the server enforces a 300KB limit.
- Professional directory cards display the saved profile photo when available.
- Professional detail pages display the profile photo when available.
- Profile photo data is stored on the user's account and returned only where needed for the authenticated account or public professional listing.

## Work photos
- Business/work portfolio uploads are now limited to **1–3 photos**, not 1–5.
- The browser validation, upload UI, server validation, and PostgreSQL-backed flow all enforce the 3-photo maximum.

## Cache
- Service-worker cache version was bumped so phones do not keep the previous JavaScript/CSS behavior.
