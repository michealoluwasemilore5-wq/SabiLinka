# Worker data fix
Removed the hard-coded Tunde Ade placeholder. The Professionals page now requests `/api/listings?role=worker` and the backend filters to approved listings owned by worker accounts. If there are no real workers in the database, the UI shows an empty state instead of inventing one. The mobile hamburger is explicitly right-aligned.
