# Knowledge ingestion: status and open items

**Updated 2026-12-07 | Phase 1 (PDF manuals). Video ingestion is phase 2.**

## Done (on `development`)

| Area | What works |
|---|---|
| Upload | PDF manuals with checks (type, size, page count) |
| Generation | Gemini structured output. Model `gemini-3.5-flash`, backup `gemini-3.5-flash-lite` on overload/timeout, 240 s timeout, PDF sent inline, prompt `ingest-v3`. Drafts written by the backup model are flagged **Expert review needed**. |
| Review | Draft editing (criteria, manual checks, common mistakes, manual page links); workflow lint blocks publishing a broken workflow |
| Versions | Publishing saves an immutable version (v1, v2, …). Attempts are pinned to the version they started on, so editing a task never changes a run in progress. |
| Retrieval | `GET /api/attempts/:id/context`: the pinned current step, its criteria and reference media, for the guidance and verification modules |
| Demo | Seed task "Remove and refit a car wheel" has verification criteria on every step. Demo manuals for live generation: [`demo/ks-60-shelf-text.pdf`](demo/ks-60-shelf-text.pdf) and [`demo/ks-60-shelf-diagram.pdf`](demo/ks-60-shelf-diagram.pdf) (a fictional product made for testing). |
| Tests | API unit 43, e2e 31 (needs a local `guidelens_test` database) |

## Open items

| # | Item | Notes |
|---|---|---|
| 1 | Test `gemini-3.5-flash` on real manuals | So far only flash-lite has been run on real furniture manuals: steps, pages and parts were right; criteria were vague and some counts were missed. |
| 2 | Duplicate rule in two lists | The same rule can appear as a manual check and, reworded as its opposite, as a common mistake. Prompt `ingest-v3` forbids it and exact duplicates are removed in code, but flash-lite still did it once on a real manual; `gemini-3.5-flash` is untested on v3 (quota). Option: a lint warning for the reviewer. |
| 3 | Step progression decision | `nextStepId()` moves the intern on while their proof is still **pending** review. The shared schema says this is intended; needs a team decision. |
| 4 | Duplicate upload detection | SHA-256 per user + task (action guide A2). Planned last. |

## Needs a decision or another owner

- **Gemini quota:** the current key is on the free tier, with 20 requests per day per model. That is risky for a live demo; billing or credits are needed.
- **Platform migration (teammates):** Firestore, Cloud Storage and Firebase Auth replace the local Postgres and storage; move `GEMINI_API_KEY` to Secret Manager for deployment.

## Running locally

- Run `npx -y pnpm@12.18.0 db:seed` (from `apps/api`) to add the criteria to an existing demo task: it publishes them as a new version.
- On Windows, the `db:migrate` and `db:seed` scripts don't load the env files: their `${NODE_ENV:-development}` isn't expanded. Load `.env.<env>` and `.env.<env>.local` into the shell first.
