# SabiLinka Google Search Console / SEO preparation

This release prepares the live SabiLinka site for Google indexing. No new subfolder or deployment directory is required.

## Public URLs prepared for indexing

- https://sabilinka.shop/
- https://sabilinka.shop/login
- https://sabilinka.shop/signup

## Changes in this release

- Login and Sign Up now use `index,follow` instead of `noindex`.
- Added explicit Googlebot `index,follow` directives to Login and Sign Up.
- Added Login and Sign Up to `public/sitemap.xml`.
- Kept the canonical URLs as `/login` and `/signup`.
- Corrected the legacy `public/index.html` canonical/structured-data homepage URL to the root domain `/` so it does not compete with the production homepage.
- Existing private account pages remain protected with `noindex` and are not added to the sitemap.
- Existing `robots.txt` continues to expose the sitemap and block API/admin areas.

## Google Search Console verification

Search Console account verification cannot be completed from inside this ZIP because Google issues a unique verification token for the site owner. The recommended method for a domain such as `sabilinka.shop` is DNS verification in Google Search Console.

After deployment:

1. Open Google Search Console.
2. Add a **Domain property** for `sabilinka.shop`.
3. Google will provide a TXT DNS record.
4. Add that TXT record to the DNS provider managing `sabilinka.shop`.
5. Complete verification in Search Console.
6. Submit `https://sabilinka.shop/sitemap.xml`.
7. Use URL Inspection to request indexing for `/`, `/login`, and `/signup`.

Google decides whether and when individual pages appear in search results; sitemap submission and indexing requests do not guarantee a specific ranking or search-result position.
