# SabiLinka Live Worker ↔ Customer Tracking

Implemented as a booking/session-specific live location system.

Flow:
1. Customer logs in and selects an approved worker listing.
2. Customer presses "Request live tracking"; a tracking session is created with status `requested`.
3. Worker opens Live Tracking Requests and accepts.
4. Both phones can explicitly enable live location. Browser GPS permission is requested by the device.
5. GPS updates are sent to the authenticated backend and streamed to the other participant over authenticated Server-Sent Events (SSE).
6. The map shows customer and worker markers, a route line, distance, and live status.
7. Either party can stop tracking; sharing is disabled when the session ends.

Privacy:
- Exact GPS coordinates are never exposed in public listings.
- Only the two authenticated participants in the tracking session can read the session.
- Location updates are rejected unless that participant has enabled sharing.
- Tracking ends by user action or the service flow; production apps should also end it when a booking is completed/cancelled.
- Browser permission remains controlled by the device/browser.

Important production note:
A browser/PWA may stop or throttle GPS when backgrounded or the browser is closed. For guaranteed background worker tracking, a native mobile app with platform background-location permissions is recommended.
