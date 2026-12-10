# Deploying GuideLens to Google Cloud

```
Browser ──► Firebase Hosting  (https://<project>.web.app)
              ├─ /api/**  ──► Cloud Run  guidelens-api  (NestJS) ──► Cloud SQL Postgres
              │                                          ├────────► Cloud Storage (uploads)
              │                                          └────────► Gemini API (Flash, Flash Lite, Live tokens)
              └─ **       ──► Cloud Run  guidelens-web  (Next.js)
Browser ──► Gemini Live API directly (short-lived token from the api)
```

One domain for the web app and the API, so the session cookie is first-party. Firebase Hosting
forwards only a cookie named `__session` to Cloud Run, so the api runs with `SESSION_COOKIE_NAME=__session`.

## One-time setup (person with the Google account)

1. `gcloud auth login` and `npx firebase-tools login`.
2. Create or choose a project, enable billing (Blaze), and note its project ID.
3. Put the Gemini key in `apps/api/.env.development.local` as `GEMINI_API_KEY=...` (the script copies it into Secret Manager without printing it).

## Deploy

Run from Git Bash at the repository root:

```bash
PROJECT_ID=<project-id> bash deploy/deploy.sh          # infra + build + deploy (safe to repeat)
PROJECT_ID=<project-id> bash deploy/deploy.sh images   # code change only: rebuild + redeploy
```

This takes about 20 min the first time, of which Cloud SQL is about 10 min. Migrations run when the api starts, and the `guidelens-seed` job creates the demo users.

Demo users are `admin@`, `instructor@` and `intern@guidelens.local`. Their shared password is in Secret Manager:

```bash
gcloud secrets versions access latest --secret seed-user-password --project <project-id>
```

## Live deployment and checks (2026-12-10)

The deployment is live at **https://gdp-event-uxs75y.web.app** (project `gdp-event-uxs75y`, region `asia-south1`). The results of the checks run through Hosting:

| Check | Result |
|---|---|
| Pages and `/api/health` (database and storage) | 200 |
| Login as admin, instructor and intern; `__session` cookie reaches the API | 200 |
| Create task → add step → publish → start attempt → upload photo → submit | all 2xx, 0.3–1 s each |
| "Check my step" (Gemini 3.5 Flash) on a real Arduino frame | APPROVED in 3.5 s; attempt completed |
| PDF manual (4 MB) → generated steps | 12 steps in 46 s, Gemini 3.5 Flash, no fallback |
| Gemini Live session token | issued in 0.7 s |

## Limits of this deployment

| Limit | Effect |
|---|---|
| Firebase Hosting proxies a request for at most **60 s** | Generating steps from a manual can take longer. The web app then follows the saved generation status until it finishes. |
| Uploads through Hosting are capped at about **32 MB** | Keep reference videos short. |
| `db-f1-micro` and `--min-instances 0` | Cheap, but the first request after idle takes a few seconds. For the demo, open the site once beforehand. |
| Data is still in Postgres (Cloud SQL) and login is the app's own | Moving to Firestore and Firebase Auth is planned, not done (docs/ARCHITECTURE.md §2). |
