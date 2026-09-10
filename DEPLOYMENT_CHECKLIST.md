# SabiLinka deployment checklist

Before launch add these environment variables in hosting:
- DATABASE_URL
- JWT_SECRET
- PAYSTACK_SECRET_KEY
- BREVO_API_KEY and sender email

Run database setup before first launch.

Use HTTPS and keep .env private.


## Internal chat + service location
- No worker phone/WhatsApp contact fields are used by the application.
- Customer chat requests require a full service address and map-selected coordinates.
- The map uses Leaflet + OpenStreetMap; no map API key is required.
- Database setup migrates existing listings by removing legacy phone/WhatsApp columns and adds service location fields to conversations.


## SEO setup
The production build now exposes `/robots.txt` and a dynamic `/sitemap.xml`, adds homepage Organization/WebSite structured data, canonical/Open Graph metadata, and marks private dashboard/admin pages `noindex`. After the custom domain is live, submit `https://sabilinka.shop/sitemap.xml` in Google Search Console.
