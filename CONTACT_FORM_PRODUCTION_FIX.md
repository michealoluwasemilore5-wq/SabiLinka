# SabiLinka contact form production fix

## Hamburger
The production Helmet CSP blocks inline `onclick` handlers. The menu is now bound from `app.js`, so the mobile hamburger works under the production CSP.

## Contact
The server sends the form through EmailJS REST. Render must contain:
- EMAILJS_SERVICE_ID
- EMAILJS_TEMPLATE_ID
- EMAILJS_PUBLIC_KEY
- EMAILJS_PRIVATE_KEY
- CONTACT_TO_EMAIL=sabilinka12@gmail.com
- CONTACT_PHONE=09159083859

The EmailJS template should contain the form variables `name`, `email`, `phone`, `subject`, `message`, `reply_to`, `to_email`, `contact_phone`, and `submitted_at` (or use a fixed recipient in the EmailJS template).

If EmailJS rejects the request, Render logs now record the HTTP status and EmailJS response body without logging any secret keys.
