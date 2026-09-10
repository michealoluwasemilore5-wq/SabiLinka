# Login Lockout Policy

SabiLinka now applies a server-side progressive password lockout policy per user account:

1. 6 consecutive incorrect passwords → locked for 1 minute.
2. After that lock expires, 3 more incorrect passwords → locked for 10 minutes.
3. After that lock expires, 3 more incorrect passwords → locked for 1 hour.
4. After that lock expires, 3 more incorrect passwords → locked for 1 day.
5. After that lock expires, 3 more incorrect passwords → permanently blocked.

A successful login resets the failed-attempt counter and temporary lock stage. Permanent blocking is stored in PostgreSQL and cannot be bypassed by waiting.
