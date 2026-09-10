# SabiLinka sitemap fix

This package explicitly serves:
- https://sabilinka.shop/sitemap.xml as XML
- https://sabilinka.shop/robots.txt as plain text

The sitemap contains only real public HTML pages found in `public/`.
No URL fragments such as `/#services` are included.

Deploy this version to Render, then open the sitemap URL in a browser.
You should see XML beginning with `<?xml version="1.0" encoding="UTF-8"?>`
instead of the SabiLinka homepage.

After deployment, in Google Search Console:
Search Console → Sitemaps → enter `sitemap.xml` → Submit.
