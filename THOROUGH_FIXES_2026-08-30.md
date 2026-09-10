# SabiLinka Thorough Fixes — 30 Aug 2026

## Scope
Focused on the publicly visible/static and data-loading issues in the supplied project, plus the reported business work-photo upload problem. Account-only workflows were not claimed as live-tested.

## Fixes applied
- Added an 8-second timeout to the shared public API client so pages cannot remain on a loading state forever when the API is unreachable or sleeping.
- Kept the existing local category/location fallbacks so public directories can render useful controls immediately.
- Changed the generic directory loading message from "Loading professionals" to "Loading providers".
- Hardened business work-photo processing:
  - accepts `image/*` from phone galleries;
  - keeps the crop editor when available;
  - automatically falls back to direct canvas compression if the crop editor cannot decode/process the selected image;
  - converts fallback images to JPEG;
  - keeps output safely below the server's 180 KB decoded-image limit;
  - supports 1–3 work photos as intended;
  - updated cache-busting versions so deployed browsers receive the corrected JavaScript.
- Kept server-side validation for 1–3 JPG/PNG/WebP portfolio images.
- Synced the root duplicate `app.js` and `list-business.js` with the actual `public/` versions to prevent stale preview copies.
- No real secrets were added.

## Verification performed
- Node syntax check: all JavaScript files passed.
- Production static check: passed.
- Public HTML relative asset check: 0 missing assets.
- Checked 37 public HTML pages in the supplied project.
- Checked for known fake/demo provider content: none found.
- Verified the portfolio save/attach flow exists for both paid and free listings.
