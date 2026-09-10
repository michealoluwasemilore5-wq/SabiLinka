# SabiLinka Technical Audit + Fixes — 2026-09-10

## Fixes applied

1. **Render/503 startup resilience**
   - The server now binds to the configured port immediately.
   - PostgreSQL initialization is retried up to 8 times with backoff.
   - The `/api/health` endpoint reports `503` until the database is actually reachable.
   - Other API routes return a clear temporary `503` while database initialization is incomplete.
   - A transient database startup failure no longer immediately terminates the Node process and hides the real failure behind a platform-level 503.

2. **SEO sitemap cleanup**
   - Removed `/login` and `/signup` from `sitemap.xml` because they are account-entry pages rather than useful public search landing pages.
   - Kept public service/city pages, guides, directories and other indexable pages in the sitemap.
   - Synchronized the root `sitemap.xml` with `public/sitemap.xml`.

3. **Public-page indexing**
   - Public professional/business/service/product detail pages remain indexable.
   - Private account/workflow pages retain `noindex,nofollow,noarchive` controls.

4. **Marketplace ranking**
   - Default ranking uses transparent trust signals such as verification, rating, reviews, completed jobs, responsiveness and availability.
   - Near-me searches prioritize distance and then use trust/reputation signals as tie-breakers.

5. **Consistency and static integrity**
   - All JavaScript files pass Node syntax validation.
   - All public HTML local asset references resolve.
   - Production static checks pass.
   - Security checks pass.

## Validation performed

- `node --check` on every JavaScript file: PASS.
- Production static check: PASS (42 HTML pages checked by the project script).
- Security check: PASS.
- Public HTML relative asset/link scan: PASS (0 broken references).
- Public SEO city/service pages: no `noindex` found.
- Sitemap private login/signup entries: removed.

## Important deployment limitation

A live PostgreSQL transaction test cannot be performed from this ZIP-only environment because the production database credentials/data are not included. After deploying, the Render health endpoint should be checked first. If it remains 503, the cause is normally a database/environment configuration problem rather than a browser-side page problem.

## Deployment requirements

Render must have valid values for the production variables listed in `render.yaml`, especially `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, `SITE_URL`, `FRONTEND_URL`, and `CONTACT_TO_EMAIL`.
