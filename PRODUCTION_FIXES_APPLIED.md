# SabiLinka Production Fixes Applied

This build removes development-only public messaging and fixes production routing/API issues while keeping the existing SabiLinka architecture and PostgreSQL backend.

## Fixed

- Removed public preview/sample-provider fallback messaging.
- Removed the automatic demo/location-test worker seed from the production SQL and server startup.
- Frontend API requests now use `/api/...`, so they do not become broken paths on nested business URLs.
- Fixed nested `/business/:ownerSlug/:businessSlug` pages so their CSS, JS, images, navigation and API calls work correctly.
- Fixed `/business/:id` detail lookup error handling.
- Fixed professional/business detail page initialization for nested business URLs.
- Fixed sitemap generation to use `created_at` instead of the non-existent `updated_at` column.
- Fixed Paystack webhook signature verification by preserving the raw request body before JSON parsing.
- Added missing PostgreSQL migrations for listing `state`, `latitude` and `longitude`.
- Added a private owner-only **System Health** panel to the Admin Control Center.
- Added owner-only checks for database connectivity, required configuration, Paystack, Brevo, contact email configuration and runtime status without exposing secrets.
- Converted public HTML asset/navigation URLs to root-relative paths to prevent 404s on nested routes and custom 404 URLs.
- Removed the public yellow preview/developer notice and replaced backend failure states with customer-friendly messages.
- Added production static checks for preview text, root-relative assets, API base path, sitemap schema compatibility and Paystack raw-body verification.

## Important database note

This package does not automatically delete existing production records. If an old database already contains the previous test/demo worker, it will remain until the owner removes it from the private Admin Control Center.

## Deployment

Run:

```bash
npm install
npm run db:setup
npm start
```

For Render, keep the existing Node service and PostgreSQL connection variables. The included `render.yaml` remains the deployment configuration.
