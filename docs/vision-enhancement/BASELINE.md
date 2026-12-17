# Protected submission • 17 December 2026

Pin dcd11d836ce0028118249bd5b204a8999ba287e8 (PR #3). Local main and GitHub main matched. Tree 36755d7312d1629a70f516b24cf6a9e88a962ce2 equals development e90cc07, the submission cleanup. README identifies main as submitted. Deployment history 9a096cb and README describe the live site. No authenticated revision-to-SHA evidence was available here. Obtain Cloud Run image provenance and Firebase release metadata before claiming production parity.

Other tips at audit: development-hansaja 4053acb, claude/heartbeat-evidence-87f338 12f58f5, claude/perception-eval-progressive ba6cc76 and claude/perception-signals-cbde5b 89b35e4. The latter has 17 commits outside main. The original checkout had one tracked test diff plus untracked local tooling, database and logs. All excluded from this run.

## Clean worktree results

Windows, Node 24.24.0, pnpm 12.18.0 frozen offline install, Postgres 18.1 on loopback port 5433. Ran package commands directly in their directories. Logs are local under .turbo/audit/ with exit codes in results.txt.

| Check | Observed |
| --- | --- |
| Shared | tsc build and noEmit passed |
| API | Nest build and tsc passed. Oxlint type-aware exited 0 with five warnings |
| Web | Next typegen, tsc and Next production build passed. ESLint failed react-hooks/set-state-in-effect at apps/web/src/app/dev/guidance/page.tsx:73 |
| Vitest run | API 119/119 across 14 files, web 106/106 across 11 files |
| Integration | Five migrations committed on fresh guidelens_vision_baseline_test. NODE_ENV=test Vitest with vitest.config.e2e.ts and memory storage passed 34/35 across six files. verification.e2e-spec.ts:273 got HTTP 500 from missing parts in GeminiStub |
| Prior local demo | Original checkout only. Intern login, five-step wheel task and first step opened. Camera and live inference unmeasured |

Repeat in a clean checkout with shared built first. Run package check-types, lint, build and test where defined. For e2e first build API, set NODE_ENV=test, DATABASE_HOST=127.0.0.1, DATABASE_PORT=5433, DATABASE_NAME to a fresh dedicated test database and STORAGE_DRIVER=memory. Run node --env-file=.env.test node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js then node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts from apps/api. Keep local patches out of the control.
