# Photo crop update — 2026-08-26

- Added an in-app photo crop editor with drag-to-position, zoom slider, zoom buttons and mobile touch support.
- Profile photos use a circular crop and are compressed before upload.
- Profile crop is available during signup and from the dashboard when adding/changing a profile photo.
- Business/work photos use a square crop before upload.
- Work photo limit remains 1–3 photos and is enforced by the UI, form validation, client submission and server validation.
- Portfolio crops are compressed to stay within the server's 180KB per-photo limit.
- Updated service-worker cache version to force clients to receive the crop editor.
- Production static checks pass.
