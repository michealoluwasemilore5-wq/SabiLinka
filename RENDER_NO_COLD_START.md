# SabiLinka — Render no-cold-start deployment

The screenshot showing `APPLICATION LOADING`, `INCOMING HTTP REQUEST DETECTED`, and `SERVICE WAKING UP` is Render Free instance cold-start behavior. It happens before SabiLinka receives the request, so frontend/backend code cannot remove that Render screen.

This package changes `render.yaml` from `plan: free` to `plan: starter`. A paid always-on Render web service avoids the Free-instance sleep/wake behavior and is the reliable production solution.

## Deploy
1. Commit/push this package to the Git repository used by the SabiLinka Render service.
2. In Render, make sure the service is using the paid Starter plan (or upgrade the existing service to Starter).
3. Keep the existing environment variables.
4. Deploy the latest commit.
5. Verify `/api/health` returns `{ "ok": true, "database": "connected" }`.

## Important
Changing the plan has a cost. If you stay on Render Free, the wake-up screen can still occur after inactivity; there is no code-only way to guarantee that Render will never show it.
