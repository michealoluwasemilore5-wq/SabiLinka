# SabiLinka photo-upload fixes — 2026-09-08

## Fixed paths
- Dashboard profile photo: fixed the script-order race where `app.js` could run before the deferred cropper.
- Profile photo: added a safe client-side fallback crop/downsample path and reduced output to a reliable size.
- Signup profile photo: now uses the same shared photo preparation fallback.
- Discover work-photo upload: now uses the shared photo preparation fallback and returns actionable server validation errors.
- Business listing work photos: preserved the existing working crop/compress flow.
- Chat attachments: preserved the existing multipart/FormData flow.

## Backend hardening
- Profile photos are validated for real image signatures and limited to 180 KB binary payloads.
- Discover photos keep image-signature validation and 350 KB binary limit.
- Registration photo validation now returns a normal API error instead of escaping before the registration try/catch.

## Cache
- Service-worker cache version bumped so deployed clients can replace stale static assets.

## Verification
- JavaScript syntax checks passed.
- Production static checks passed.
- Security checks passed.
- Free-listing payment guard passed.
- Dedicated photo-upload regression checks passed.
