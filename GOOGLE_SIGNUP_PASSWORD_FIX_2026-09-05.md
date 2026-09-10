# SabiLinka Google Sign-up Password Fix — 2026-09-05

## What was wrong
The Google button on the sign-up page sent the verified Google credential directly to `/api/auth/google`. The backend immediately created a new Google account with `password_hash = NULL`, so a new user was never asked to create a SabiLinka password.

## What is fixed
- Google **Sign Up** now has a separate flow from Google **Login**.
- A new Google sign-up first verifies the Google ID token but **does not create the account yet**.
- SabiLinka then displays a password dialog asking the user to create and confirm a password.
- Password requirements match normal SabiLinka registration: at least 8 characters, with a letter and a number.
- The selected account type (Customer/Professional) and phone number from the sign-up form are carried into the Google account creation request.
- The password is securely hashed with the existing SabiLinka scrypt password hashing function before being stored.
- Google-created accounts now have both `google_id` and a real `password_hash`, so the user can later log in either with Google or with email + password.
- Existing accounts cannot be silently duplicated by Google sign-up; the user is told to log in instead.
- Normal Google **Login** remains passwordless because Google itself verifies the user's identity.
- Email verification remains satisfied by Google's verified email for Google-created accounts.

## Validation performed
- `node --check server.js`
- `node --check public/google-auth.js`
- `node --check google-auth.js`
- `node --check public/app.js`

A live database/Google OAuth transaction still requires the production environment credentials and cannot be truthfully simulated inside this offline audit environment.
