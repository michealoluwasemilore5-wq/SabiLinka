# SabiLinka Google Sign-In setup

Google sign-in is implemented with Google Identity Services and server-side ID-token verification.

## Production setup

1. In Google Cloud Console, create/select a project.
2. Configure an OAuth 2.0 Web application client.
3. Add `https://sabilinka.shop` as an authorized JavaScript origin.
4. Set the production environment variable `GOOGLE_CLIENT_ID` to the Web Client ID.
5. Redeploy SabiLinka.
6. Test both Login and Sign Up on a real HTTPS device.

The browser only receives the public client ID. The server verifies the returned Google ID token, issuer, audience, expiry and verified email before issuing a SabiLinka session token.

Do not put a Google client secret in frontend files.
