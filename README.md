# GuideLens AI

**An AI coach that watches through the camera while you do a physical task, guides you step by step, catches mistakes, and checks each step before you move on.**

1. **Knowledge ingestion:** an instructor uploads a PDF manual. Gemini drafts the steps, each with checks a camera can verify. An expert reviews and publishes them.
2. **Live guidance:** the learner points a phone or laptop camera at the work.
   - Gemini Live reports the parts it sees, and a text judge decides what that means.
   - Arrows, boxes and a red mistake marker are drawn on the parts, and voice gives short instructions. Graphics follow the part between looks.
   - A second model (Flash Lite) confirms "looks done" and mistakes before anything is said.
3. **Verification:** "Check my step" sends a sharp photo to Gemini Flash. A rule engine approves the step, rejects it, or asks for manual checks, and only an approval moves the learner on.

Built on Google: Gemini (Flash, Flash Lite, Live), Cloud Run, Cloud SQL, Cloud Storage, Secret Manager and Firebase Hosting.

- Architecture, demonstrated results and limitations: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (§11–14). Diagram: [docs/architecture.drawio](docs/architecture.drawio) (open in [app.diagrams.net](https://app.diagrams.net)).
- Deployment: [deploy/README.md](deploy/README.md).

**Status (2026-12-10):** working end-to-end prototype, deployed. Firestore and Firebase Auth are planned and not built; data is on Cloud SQL Postgres (ARCHITECTURE.md §11).

**Branches:** `main` is the submitted, stable version. Day-to-day work happens on `development` and reaches `main` through pull requests (latest: [#3](https://github.com/dev-fest-2026/dev.fest/pull/3)). The live site is deployed from the same code.

## Try it live

**https://gdp-event-uxs75y.web.app** (any modern browser; allow camera access when asked)

| Role | Email | Password | What you can do |
|---|---|---|---|
| Instructor | `instructor@guidelens.local` | `DjRTOWC5kfHJ8cO` | Upload a manual, review and publish steps |
| Intern | `intern@guidelens.local` | `DjRTOWC5kfHJ8cO` | Do a task with live camera guidance |
| Admin | `admin@guidelens.local` | `DjRTOWC5kfHJ8cO` | Same as instructor |

These are prototype demo accounts. A demo task, **"Remove and refit a car wheel"** (5 steps), is already published.

## Demo videos

Recorded runs of the full loop on an Arduino Nano assembly task, played to the app at natural speed:

| File | What it shows |
|---|---|
| `GuideLens-arduino-highlights-2min.mp4` | 2-minute cut: guidance, arrows and step approval |
| `GuideLens-arduino-highlights.mp4` | Longer highlights |
| `GuideLens-arduino-demo.mp4` | Full run |

The videos are kept outside git (too large for the repository); ask the team for the shared links.

## How to use GuideLens (step-by-step guide)

### A. Instructor: turn a manual into a guided task

1. Sign in as the **instructor** → **Tasks** → **New task**. Give it a title and description.
2. In the task, upload the **Assembly manual (PDF)**. Gemini reads it and shows **Generating steps** (usually under a minute; the page keeps checking even if it takes longer).
3. **Review every step** (*Expert review needed*). For each step check the **instruction**, **what "done" looks like**, the **manual page**, and the **workflow checks**: the things a camera can see (a part present, in the right place, facing the right way). Tick **Required** on the checks a step must pass. Add **manual checks** for things the camera cannot see (for example "screw is tight").
4. Optionally attach reference photos to a step; they help Gemini tell similar parts apart.
5. **Publish**. Publishing is blocked until every step has at least one required check. To edit a published task, unpublish it; learners already in progress keep the version they started.

### B. Intern: do the task with the camera

1. Sign in as the **intern** → **Your tasks** → open a task → **Start task** (or **Continue** to resume).
2. Allow camera access and point the camera at the work area. Keep the parts in view and the light good. A phone held steady or a laptop webcam both work.
3. Work normally. Every few seconds the app looks at the camera when the picture changes:
   - **boxes and labels** mark the parts it found, and an **arrow** shows what to move and which way;
   - a **red marker** and **"Fix this"** appear on a wrongly placed part, with a spoken correction;
   - **"Can't see it clearly"** means: move closer, add light, or hold still.
   It stays silent while things go fine.
4. When the step looks done (green boxes, **"Looks done"**) or whenever you think it is, press **Check my step**. A sharp photo is checked against each required check:
   - **Step approved** → the next step opens automatically;
   - a failed check → read the reason, fix it, and check again;
   - asked to confirm → answer the manual checks (yes/no);
   - unclear photo → **Retake photo** from a better angle.
5. After the last step you see **Task complete**. You can close the app at any time and continue later from the same step.

Only an approved check moves you forward: the AI suggests, the rule engine decides.

### Tips for good results

- Show the whole work area first, then the parts the step is about.
- Avoid strong backlight and very fast hand movements; hold still for a moment when a step is finished.
- The free Gemini quota is small: if checks start failing with "busy", wait a minute and try again.

| Part | Tech | Path | Port |
|---|---|---|---|
| Intern app (PWA) | Next.js 16 (App Router) + MUI 9 | `apps/web` | 3000 |
| Backend API | NestJS 12 + TypeORM | `apps/api` | 4000 (`/api` prefix) |
| Database | PostgreSQL 18 (Docker) | `docker-compose.yml` | 5433 on host |
| File storage | SeaweedFS, S3-compatible (Docker) | `docker-compose.yml` | 8333 on host |
| Shared schemas | Zod (roles, statuses, upload limits, request shapes) | `packages/shared` | – |
| Monorepo | Turborepo + pnpm workspaces | `turbo.json` | – |

`@guidelens/shared` is used by both apps, so the API and the web app validate with the same rules.

## Prerequisites
Node ≥ 22 (images use Node 24), pnpm 12, Docker with Compose v2.

```bash
pnpm install
```

## Environments

| Env | API env file | Web env file | Database |
|---|---|---|---|
| development | `apps/api/.env.development` | `apps/web/.env.development` | `guidelens_dev` |
| test | `apps/api/.env.test` | `apps/web/.env.test` | `guidelens_test` |
| production | `.env.production.example` → real values in your host / root `.env` | build arg `NEXT_PUBLIC_API_URL` | `guidelens` (own volume) |

The dev/test files hold only local, non-secret defaults and are committed. Put personal overrides in `*.local` files (git-ignored). Never commit `.env` or `.env.production`.

> The Docker DB is mapped to host port **5433** so it doesn't clash with a Postgres already running on 5432.
>
> Tests use `STORAGE_DRIVER=memory`, so they need only Postgres. Locally without Docker storage you can also use `STORAGE_DRIVER=local`.

## Day-to-day (apps on your machine, DB in Docker — fastest)

```bash
docker compose up -d         # Postgres (guidelens_dev + guidelens_test) + S3 storage (bucket auto-created)
pnpm db:migrate              # apply migrations
pnpm db:seed                 # demo users + demo task (safe to re-run)
pnpm dev                     # web :3000 + api :4000 via Turborepo
```

Camera access on a phone needs HTTPS: `pnpm --filter web dev:https`.

## Everything in Docker

```bash
pnpm docker:dev     # db + api + web with hot reload (migrations run on boot)
pnpm docker:down
pnpm docker:test    # runs API unit + e2e tests against guidelens_test, exits with the result
POSTGRES_PASSWORD=... S3_SECRET_ACCESS_KEY=... pnpm docker:prod   # or set them in a root .env (see .env.example)
pnpm docker:prod:down
```

## Database migrations (TypeORM)

Schema changes go through migrations only (`synchronize` is off). Files live in `apps/api/src/database/migrations`.

```bash
pnpm --filter api db:migrate                                         # run pending
pnpm --filter api db:migrate:revert                                  # undo last
pnpm --filter api db:migrate:generate src/database/migrations/AddX   # diff entities → migration
pnpm --filter api db:migrate:create   src/database/migrations/AddX   # empty migration
NODE_ENV=test pnpm --filter api db:migrate                           # against the test DB
```

In Docker/production the API applies pending migrations on start (`DATABASE_MIGRATIONS_RUN=true`). The seed refuses to run in production unless `ALLOW_PROD_SEED=true`.

## Quality checks

```bash
pnpm build
pnpm check-types
pnpm lint
pnpm test        # unit
pnpm test:e2e    # needs the DB running
```

## Login and roles

- Email + password → server-side session in an **httpOnly cookie** (`@nestjs/authentication`, sessions stored in Postgres `user_sessions`). The web app must call the API with `credentials: 'include'`.
- Every API route requires login unless marked `@Public()`. Limit a route by role with `@Roles('admin', 'instructor')`.
- Roles: `admin`, `instructor` (both "staff": manage guides, review work), `intern`.
- Logins posted from websites not in `CORS_ORIGIN` are refused (CSRF protection).

Demo users (dev seed): `admin@guidelens.local`, `instructor@guidelens.local`, `intern@guidelens.local`. Locally their shared password is `SEED_USER_PASSWORD` in `apps/api/.env.development`; on the deployed site it is the one under [Try it live](#try-it-live) (Secret Manager `seed-user-password`).

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/login` `{ email, password }` | anyone |
| POST | `/api/auth/logout` | signed in |
| GET | `/api/auth/me` | signed in |

## Data model (Phase 1)

`users` · `user_sessions` · `tasks` → `task_steps` → `step_media` (reference images/videos) · `media_assets` (every upload + its automatic check results) · `attempts` (an intern doing a task) → `step_submissions` (photo/video proof, supervisor verdict, `ai_result` reserved for later AI checks).

## Admin: tasks and verified uploads (Phase 2)

Sign in as an instructor or admin at `http://localhost:3000/login` → **Tasks** (`/admin/tasks`). Interns who open `/admin` see "Not allowed".

- **Task list**: filter by status, create a task (it starts as a draft).
- **Task editor** (`/admin/tasks/:id`): edit the title and description; add, edit, reorder and delete steps; attach reference photos and videos to each step.
- **Draft → Published → Archived.** Only drafts can be edited ("Unpublish to edit"). Publishing needs at least one step; otherwise the page lists what's missing. Interns only see published tasks.

Every upload is checked on the server **before** it is kept. A file that fails any check is deleted, and the API answers `422` with the result of each check:

| Check | Rule |
|---|---|
| File type | Read from the file's own bytes, not its name: JPEG, PNG, WebP · MP4, WebM, MOV |
| Size | Images up to 10 MB, videos up to 100 MB |
| Opens | The image or video can be read |
| Picture size | At least 320×240 |
| Length | Videos up to 60 s |

The limits are in `packages/shared/src/media-limits.ts`, shared by the API and the web app.

| Method | Path | Who |
|---|---|---|
| POST | `/api/media` (multipart, field `file`) | signed in |
| GET | `/api/media/:id`, `/api/media/:id/content` | staff, the uploader, or anyone for media on a published task |
| DELETE | `/api/media/:id` | staff or the uploader (`409` while it is in use) |
| GET | `/api/tasks?status=`, `/api/tasks/:id` | signed in (interns: published only) |
| POST | `/api/tasks` | staff |
| PATCH / DELETE | `/api/tasks/:id` | staff, drafts only |
| POST | `/api/tasks/:id/publish` · `/draft` · `/archive` | staff |
| POST | `/api/tasks/:id/steps` | staff |
| PUT | `/api/tasks/:id/steps/order` `{ stepIds }` | staff |
| PATCH / DELETE | `/api/tasks/:id/steps/:stepId` | staff |
| POST | `/api/tasks/:id/steps/:stepId/media` `{ mediaId }` | staff |
| DELETE | `/api/tasks/:id/steps/:stepId/media/:mediaId` | staff |

## Intern app: camera proof (Phase 3)

Sign in as an intern at `http://localhost:3000/login` → **Your tasks** (`/`). Staff who open the intern pages see "Not allowed" with a button to the admin area.

- Open a task → **Start task** (or **Continue**). Each step shows the instruction, what "done" looks like and the reference media.
- **Take photo** / **Record video** opens the full-screen camera (back camera first, switch camera, light where the phone has one). Videos stop by themselves just under 60 s and have no sound, so only camera access is asked for.
- Before upload the phone checks the picture: **too dark** or **blurry** shows a warning (the intern can still send it). Then **Retake** or **Use this**.
- **Use this** uploads with a progress bar, retries up to 3 times if the network or server fails, and the server runs the same upload checks as for admin files.
- A sent step shows **Pending — waiting for review**. It can be retaken until it is approved (review comes in Phase 4).
- If the camera can't open (blocked, none, or the page isn't on https), the app says why and offers **Choose a file**.

The camera needs a secure page: `localhost` works on the computer; on a phone use https (`pnpm --filter web dev:https`, or the prod stack behind https). The camera code is in `apps/web/src/components/camera/`; it has an empty overlay layer reserved for AR guides.

| Method | Path | Who |
|---|---|---|
| POST | `/api/attempts` `{ taskId }` | intern (201 new, 200 resumes the one in progress) |
| GET | `/api/attempts?taskId=` | signed in: own attempts |
| GET | `/api/attempts/:id` | the intern, or staff |
| POST | `/api/attempts/:id/steps/:stepId/submission` `{ mediaId }` | the intern (own, checked file; replaces a pending proof; `409` once approved) |

## Useful endpoints
- `GET http://localhost:4000/api/health` → `{"status":"ok","database":"up","storage":"up"}`
- `http://localhost:3000/manifest.webmanifest` → PWA manifest

## Docs followed
[Turborepo](https://turborepo.dev/docs) · [Next.js](https://nextjs.org/docs) (PWA guide, standalone output) · [MUI](https://mui.com/material-ui) (Next.js App Router integration) · [NestJS](https://docs.nestjs.com/) (configuration, TypeORM, `@nestjs/authentication`, `@nestjs/storage`)
