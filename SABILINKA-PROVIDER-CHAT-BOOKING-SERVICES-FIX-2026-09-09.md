SabiLinka Provider Linking + Services Directory Fix — 2026-09-09

Fixed:
1. Chat no longer rejects active free_launch listings. The 2-month launch promo status is now accepted by the chat conversation endpoint.
2. Chat resolves the listing owner account regardless of whether the account role is customer or worker. A customer account that owns an approved service listing can receive chats for that listing.
3. Booking resolves owner_user_id regardless of role and accepts active paid/free_referral/free_launch listings. This removes the "listing not linked with profile" failure for customer-owned listings.
4. Professional profile lookup and portfolio lookup no longer require the linked user to have role=worker when the listing itself identifies that account as the owner.
5. Added /api/services as an explicit alias for the public services directory endpoint.
6. Services page now explicitly uses the services endpoint and loads the approved directory without requiring location permission. "Near Me" remains an optional distance filter.
7. Services page heading changed from "Services near you" to "Find Services" so the default view does not imply location permission is required.
8. Existing owner_user_id links remain intact; no destructive database migration is required.

Validation:
- server.js passes node --check.
- app.js and public/app.js are synchronized.
- growth.js and public/growth.js are synchronized.
- Chat accepts free_launch.
- Booking owner lookup is no longer worker-role restricted.
