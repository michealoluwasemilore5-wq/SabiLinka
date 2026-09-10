# SabiLinka Chat Upgrade

Implemented and verified in the project source:

- WhatsApp-style message receipts: single check for sent, two gray checks for delivered, two blue checks for seen.
- Server-side delivered/read timestamps in PostgreSQL.
- Automatic read receipts when the recipient opens the conversation.
- Message editing for the sender, with an `edited` marker.
- Document/image attachments up to 10 MB using PostgreSQL BYTEA storage.
- Allowed attachment types: PDF, Word, Excel, text/CSV, ZIP and common images.
- Authenticated attachment downloads.
- Composer attachment preview and remove control.
- Existing emoji composer retained.
- Existing responsive chat UI retained and extended for attachment controls.
- Fixed chat start flow so GPS coordinates are optional when a full service address is supplied.

# OTP Verification Fix

- Hardened `auth_codes` migrations for older production databases.
- Ensured legacy OTP columns/defaults are repaired before verification.
- Verification UI now reports useful network/API errors instead of always showing a generic failure.
- OTP verification button now uses `Continue` and shows `Checking code…` while submitting.
