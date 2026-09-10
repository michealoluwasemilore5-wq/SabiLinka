# Authentication and Worker Fix

## Authentication
- Login posts to `/api/auth/login` through the shared API helper and stores the returned JWT in `localStorage`.
- Signup posts to `/api/auth/register` and now handles both verified-production OTP responses and immediate account-created responses used when no mail provider is configured in a non-production/editor environment.
- Registration validation remains JavaScript-based; HTML `required` attributes are not used.
- Dynamic email verification input no longer adds an HTML `required` attribute.

## Default worker
A verified worker is seeded idempotently on server startup and in `postgresql.sql`:
- Name: Michael Oluwasemire5
- Email: michaeloluwasemire5@gmail.com (email matching is case-insensitive)
- Role: worker
- Category: Web Designer
- Location: Lagos, Lagos
- Coordinates: 6.5244, 3.3792
- Listing: approved, verified, free_referral, active for 10 years

The password is represented only by a one-way scrypt hash in the project.
