# Knowledge ingestion: status and open items

**Updated 2026-12-07 | Phase 1 (PDF manuals). Video ingestion is phase 2.**

Covers knowledge ingestion and the workflow generation engine (guides 05/06). Both live in the
existing pipeline (`ingestion/`, `tasks/`, `attempts/`); the generation guide's separate
`/api/workflows` routes, Firestore paths, evidence store, object ids and revisions are mapped onto
it rather than rebuilt: workflow = `tasks`, version = `task_versions`, session = `attempts`.

## Done (on `development`)

| Area | What works |
|---|---|
| Upload | PDF manuals with checks (type, size, page count) |
| Generation | Gemini structured output. Model `gemini-3.5-flash`, backup `gemini-3.5-flash-lite` on overload/timeout, 240 s timeout, PDF sent inline, prompt `ingest-v3`. Drafts written by the backup model are flagged **Expert review needed**. |
| Review | Draft editing (criteria, manual checks, common mistakes, manual page links); workflow lint blocks publishing a broken workflow (including a page outside the manual) and warns when a manual check and a common mistake state the same rule. Publishing needs the author's explicit confirmation (`reviewConfirmed: true`). |
| Versions | Publishing saves an immutable version (v1, v2, …) with the manual it came from. Attempts are pinned to the version they started on, so editing a task never changes a run in progress. |
| Retrieval | `GET /api/attempts/:id/context`: the pinned current step, its criteria and reference media, manual checks with ids (`m1`, `m2`… for recording confirmations) and `sourcePage` (manual + page). `MediaService.pagePdf` turns that page into a one-page PDF for Gemini. Never calls generation. |
| Demo | Seed task "Remove and refit a car wheel" has verification criteria on every step. Demo manuals for live generation: [`demo/ks-60-shelf-text.pdf`](demo/ks-60-shelf-text.pdf) and [`demo/ks-60-shelf-diagram.pdf`](demo/ks-60-shelf-diagram.pdf) (a fictional product made for testing). |
| Tests | API unit 49, e2e 31 (needs a local `guidelens_test` database) |

## Measured extraction quality (KS-60 gold fixture)

`apps/api/scripts/eval-ingestion.mjs` scores a workflow against [`demo/ks-60-gold.json`](demo/ks-60-gold.json)
(17 facts written by hand from the manual). Saved real outputs, prompt v2:

| Model | Manual | Facts | Pages right | Steps | Invented |
|---|---|---|---|---|---|
| gemini-3.5-flash | text | 16/17 (missed: two people) | 12/13 | 6 | none |
| gemini-3.5-flash | diagram | 13/17 (missed: cam bolt count, no hammer, cam arrow, spirit level) | 9/9 | 3 | none |
| gemini-3.5-flash-lite | diagram | 5/17 | 4/4 | 3 | none |

Patterns approximate a human check; an author still compares every draft with the manual.

## Open items

| # | Item | Notes |
|---|---|---|
| 1 | Test `gemini-3.5-flash` on real manuals and prompt v3 | Only flash-lite has run on real furniture manuals (steps, pages, parts right; criteria vague, counts missed). Run `eval-ingestion.mjs --manual` once the daily quota resets. |
| 2 | ~~Step progression~~ | Done: proof alone no longer advances. A step is approved only by `POST /api/attempts/:id/verify` (APPROVED), then the attempt moves on; after the last step it is completed. See `docs/visual-perception/README.md`. |
| 3 | Duplicate upload detection | SHA-256 per user + task (action guide A2). Planned last. |

## Needs a decision or another owner

- **Gemini quota:** the current key is on the free tier, with 20 requests per day per model. That is risky for a live demo; billing or credits are needed.
- **⚠️ FLAG: development database only.** Everything here runs on the existing PostgreSQL, NestJS and attempt endpoints to stay compatible with the team's implementation. It is for development, not production. **Platform migration (teammates):** Firestore, Cloud Storage and Firebase Auth replace the local Postgres and storage before release; move `GEMINI_API_KEY` to Secret Manager for deployment.

## For the verification module

- Manual check ids are positional (`m1`…) within the pinned version, so they never shift during an attempt.
- `sourcePage` is null when the task has no manual or the step has no page.
- Common mistakes have ids too (`x1`…), and the context includes `nextStep` (for premature-action detection).

## Running locally

- Run `npx -y pnpm@12.18.0 db:seed` (from `apps/api`) to add the criteria to an existing demo task: it publishes them as a new version.
- On Windows, the `db:migrate` and `db:seed` scripts don't load the env files: their `${NODE_ENV:-development}` isn't expanded. Load `.env.<env>` and `.env.<env>.local` into the shell first.
