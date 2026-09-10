# SabiLinka Logo Display Fix — 2026-09-03

## Root cause found
- The site uses `./sabilinka-logo.png` in many pages.
- Clean routes can be opened with a trailing slash (for example `/search/`), which makes `./sabilinka-logo.png` resolve to `/search/sabilinka-logo.png` instead of the real `/sabilinka-logo.png`.
- The deployed app serves pages from `public/`, so both root and `public/` copies must stay synchronized.
- The footer uses the same dark-text logo on a dark footer, making the logo appear partially/invisibly missing.
- `install-app.js` also created a logo dynamically with the same relative path.

## Changes made
1. Changed all SabiLinka logo image references in every HTML page to `/sabilinka-logo.png`.
2. Changed dynamically generated logo references in `app.js` and `install-app.js` to `/sabilinka-logo.png`.
3. Added a runtime logo hardening pass in `app.js` so SabiLinka logo images are normalized to the root asset.
4. Added a white logo plate in dark footers so the dark brand lettering remains visible.
5. Changed clean trailing-slash routes such as `/search/` and `/services/` to 301 redirect to `/search` and `/services`, preventing relative asset resolution problems for all page assets.
6. Bumped the service-worker cache from v12 to v13 so deployed clients can pick up the corrected asset paths.
7. Kept root and `public/` copies of key files synchronized.

## Verification
- 223 SabiLinka logo references checked; 0 bad relative logo references remain.
- `sabilinka-logo.png` exists in both root and `public/` and both files have matching SHA-256 hashes.
- `server.js`, `app.js`, `public/app.js`, `install-app.js`, and `public/install-app.js` pass Node syntax checks.
- No `search_fix` subfolder exists in the packaged tree.
