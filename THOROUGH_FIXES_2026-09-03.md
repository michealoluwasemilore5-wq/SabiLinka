# SabiLinka Thorough Fixes — 3 September 2026

## Critical navigation fix
- Fixed the service worker navigation handler.
- The previous worker could return the cached `/home` page for ANY navigation when a network response was not immediately available. That made Dashboard, Settings, Chat, Bookings, Notifications and other pages appear to send the user back Home.
- Navigation is now true network-first.
- Offline fallback is limited to the exact requested URL; it never substitutes Home for another route.
- Old SabiLinka service-worker caches are deleted on activation.

## Link/navigation stability
- Reworked `js/navigation-fix.js` so it no longer calls `window.location.assign()` or prevents normal internal links.
- Browser/server navigation is now allowed to work normally, while mobile menus are still closed safely.
- This removes the possibility of a duplicate click handler cancelling or replacing a normal route change.

## Deployment/cache stability
- Bumped the service-worker registration version to force browsers to check the corrected worker.
- Added no-cache/no-store headers for HTML responses from Express so deployed phones do not keep stale HTML after a release.
- Kept API responses no-store.

## Consistency
- Synchronized key runtime files between the root preview copy and `public/`.
- Updated the build marker to identify this navigation repair.

## Verification
- `node --check server.js` passed.
- All JavaScript files in `public/` passed Node syntax checks.
- `node scripts/production-check.js` passed.
- Static HTML `href`/`src` reference audit found 0 missing local references.
- Root/public checksums match for key runtime files.
- Confirmed the new service worker contains no fallback from arbitrary navigation to `/home`.
