# Professional Directory, Location and Profile Fixes

- Professional cards now open `professional.html?id=<listing-id>` and load through `/api/professional/:id`.
- Professional profile portfolio uses `/api/professional/:id/portfolio`.
- Professional profile no longer falls through to the business-detail API.
- Existing duplicate seeded Michael Oluwasemire5 worker listings are consolidated to one active listing at startup.
- Location filters now expose all 36 Nigerian states plus the Federal Capital Territory.
- The homepage location selector contains the complete 37-location set and passes the selected state to Search.
- The Professionals directory uses a profession dropdown instead of free-text skill input.
- The profession dropdown loads the complete platform profession catalog from `/api/professions`.
- The homepage AI-style service search remains a free-text search and is unchanged.
