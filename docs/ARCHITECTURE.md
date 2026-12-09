# GuideLens AI — Prototype System Architecture

> Status: architecture baseline for the DevFest prototype (deadline **2026-12-10**).
> Sources reconciled: team memory/design notes (`memory/*.md`), the current codebase (`apps/web`, `apps/api`, `packages/shared`) as of commit `01fdf6b`.
> Proposed visual-perception changes (Gemini Live observer, evidence frames, fallback) are recorded in [ARCHITECTURE-CHANGES.md](ARCHITECTURE-CHANGES.md) until they are merged.
> Legend used throughout: **[IMPL]** = exists in code today · **[MODIFY]** = exists, must change · **[NEW]** = proposed, not built · **[PHASE 2]** = deliberately deferred.

---

## 1. Purpose and scope

GuideLens turns a product manual into an **executable, verifiable workflow** and then guides a person through it with the phone camera, checking each step against explicit criteria before letting them advance.

Core loop that the prototype must demo end-to-end:

```
Upload manual → Generate structured workflow → Expert reviews & publishes
      → Guide user (camera + voice) → Observe → Detect mistakes → Verify step → Report
```

**In scope (prototype):** PDF manual ingestion, workflow generation + expert edit, structured per-criterion verification, proactive guidance loop with voice and overlays, persistent task state, completion report, False-Acceptance-Rate evaluation on the furniture demo.

**Out of scope:** video ingestion (phase 2), custom CV models, vector search, multi-tenant orgs, real AR tracking, safety-critical tasks, horizontal scaling.

---

## 2. Reconciliation: documentation vs. implementation

The design notes and the baseline code disagree in several places. Decisions below are the ones this document builds on.

> **⚠️ FLAG: Postgres is development only, not production.** Development runs on the team's existing PostgreSQL + TypeORM, NestJS modules and attempt endpoints (`/api/attempts/...`, `attempts` = sessions), so new modules stay compatible with the current implementation. **Do not deploy this to production.** Firestore (with Cloud Storage and Firebase Auth) replaces it before release, behind the repository seam (decision 1). New code should keep database access inside services/repositories so the port stays mechanical.

| # | Topic | Design notes say | Code does today | Decision | Reason |
|---|---|---|---|---|---|
| 1 | Database | Firestore (competition requirement) | Postgres + TypeORM + migrations | **Firestore**, behind repository interfaces. Port *after* the AI loop works on the current DB. | Requirement is real, but migrating first would block the AI work that is judged. Repositories make the swap mechanical. |
| 2 | File storage | Cloud Storage for Firebase | SeaweedFS (S3 API) via `@nestjs/storage` | **Cloud Storage** (GCS is S3-incompatible in auth, so swap the `media-disk` adapter). | Same as above; storage is already behind `storage/media-disk.ts`. |
| 3 | Auth | Firebase Auth | Email/password + cookie sessions in Postgres | **Firebase Auth** on the client; API verifies ID tokens in a Nest guard. Roles kept as a custom claim / user doc. | Removes session table; `RolesGuard` logic is reusable. |
| 4 | Step verification | AI per-criterion verdict, backend rules decide | Human instructor approves/rejects a submission | **AI verdict + rule engine decides; instructor override remains** as a fallback / audit path. | Keeps the working review UI as a safety net for false approvals. |
| 5 | Progression | Advance only on verified step | `nextStepId()` treats a *pending* submission as done | **Fix**: advance only on `approved`. Set `completedAt` when last step is approved. | Current behaviour makes verification meaningless. |
| 6 | Step schema | Rich (criteria, objects, mistakes, page, dependsOn) | `title, instruction, expectedResult` | **Extend the Zod schema** in `packages/shared` (§7.2). | Verification quality depends entirely on explicit criteria. |
| 7 | Uploads | PDF manuals | Images/videos only | **Add `pdf` media kind** to the existing media pipeline. | Reuse type/size checks instead of a new upload path. |
| 8 | AI judge vs. AI voice | "Dual pipeline": Flash judges, Live speaks | No AI code at all | **Keep the split**, but make Live optional: voice adapter with a browser `speechSynthesis` fallback. | Externally-triggered speech on Live is untested; the demo must not depend on it. |
| 9 | Retrieval | "Not RAG, no vector DB" | n/a | **Agreed.** Retrieval = load the current step (+ neighbours) by id from the workflow document. | Workflow is small, structured and already ordered; embeddings add nothing. |
| 10 | Hosting | Cloud Run + Firebase Hosting | Docker Compose | **Cloud Run for both apps** (two services from existing Dockerfiles). | Dockerfiles exist; Next.js on App Hosting is optional, not needed. |
| 11 | Roles | expert / user / supervisor | admin / instructor / intern | **Keep code names.** instructor = expert/supervisor, intern = trainee. | Renaming costs time and adds no value. |

---

## 3. Architecture style

**Modular monolith, client-heavy for real-time, server-authoritative for state.**

- One NestJS API with clear modules (ingestion, workflows, sessions, verification, guidance, media, auth). No microservices, queues, or event bus.
- One Next.js PWA. The real-time loop (camera sampling, heartbeat timing, overlays, voice) runs **in the browser**, because that is where the frames and the user are; adding a server hop per frame would only add latency.
- All **decisions that change state** (approve a step, advance, complete) are made **by the API's deterministic rule engine**, never by a model and never by the client.
- Shared **Zod contracts** in `packages/shared` are the single source of truth for API payloads *and* for Gemini structured output.

**Why this fits:** 3 developers, 4 days, one demo domain. A monolith gives one deploy, one log stream, one place to debug. The only part with real-time requirements is per-user and naturally lives on the device. Module boundaries keep the Firestore/GCS swap and the future video ingestion isolated.

**Rejected alternatives:** microservices (operational overhead, no benefit at this load); fully client-side AI (puts API keys and approval logic on the device); server-side frame streaming over WebSockets (more infra, worse latency than client → API → Gemini on demand).

---

## 4. System architecture diagram

```mermaid
flowchart LR
  subgraph Client["Next.js PWA (phone browser)"]
    direction TB
    KS["Knowledge Studio<br/>upload PDF · edit/publish workflow"]
    LA["Live Assistant"]
    subgraph LAin["Live Assistant internals"]
      CAM["Camera + quality gate<br/>[IMPL]"]
      HB["Heartbeat controller<br/>[NEW]"]
      OV["Overlay renderer (Canvas)<br/>[NEW]"]
      VO["Voice adapter<br/>Live API | speechSynthesis<br/>[NEW]"]
      MC["Manual-check prompts<br/>[NEW]"]
    end
    TT["Task Tracker<br/>progress · report · review<br/>[IMPL/MODIFY]"]
    LA --- LAin
  end

  subgraph API["NestJS API (Cloud Run) — modular monolith"]
    direction TB
    AUTH["Auth guard + roles<br/>[MODIFY → Firebase]"]
    MEDIA["Media module<br/>upload checks [IMPL] + pdf [MODIFY]"]
    ING["Ingestion module<br/>PDF → workflow draft [NEW]"]
    WF["Workflows module<br/>(tasks/steps) [IMPL/MODIFY]"]
    SES["Sessions module<br/>(attempts/submissions) [IMPL/MODIFY]"]
    GUI["Guidance module<br/>observe frame [NEW]"]
    VER["Verification module<br/>Gemini judge + rule engine [NEW]"]
    REP["Report module [NEW]"]
    GEM["Gemini gateway<br/>schema-validated calls [NEW]"]
    REPO["Repositories<br/>Postgres → Firestore [MODIFY]"]
    STO["Storage adapter<br/>SeaweedFS → GCS [MODIFY]"]
  end

  subgraph Google["Google Cloud / Firebase"]
    FA["Firebase Auth"]
    FS[("Cloud Firestore")]
    CS[("Cloud Storage")]
    GF["Gemini Flash<br/>(ingest · observe · verify)"]
    GL["Gemini Live API<br/>(voice only)"]
    SM["Secret Manager"]
  end

  KS -->|REST| MEDIA & ING & WF
  TT -->|REST| SES & REP
  HB -->|frame + stepId| GUI
  MC -->|confirmations| SES
  HB -->|READY_TO_VERIFY phase| VER
  GUI --> OV & VO
  VO <-->|ephemeral token, WebSocket| GL
  Client -->|ID token| AUTH
  AUTH --> FA

  ING --> GEM
  GUI --> GEM
  VER --> GEM
  GEM --> GF
  ING --> WF
  VER --> SES
  WF & SES & REP --> REPO --> FS
  MEDIA --> STO --> CS
  API -.->|keys| SM
```

**Key boundary:** Gemini Flash is only ever called from the API (keys stay server-side). Gemini Live is the single exception — the browser connects directly with a short-lived **ephemeral token** minted by the API, because audio streaming through our server would add latency for no gain. Live has **no tools that change state**.

---

## 5. Component breakdown

### 5.1 Frontend — Next.js 16 PWA (`apps/web`)

| Component | Status | Responsibility | Inputs → Outputs |
|---|---|---|---|
| **Auth shell** (`lib/auth.tsx`, `AuthGate`) | MODIFY | Firebase Auth sign-in, attach ID token to `lib/api.ts` | credentials → ID token header |
| **Knowledge Studio** (`app/admin/*`) | IMPL + MODIFY | Upload PDF, trigger generation, show ingestion status, edit steps & criteria, publish | PDF, edits → workflow draft / published |
| ↳ Step editor (`StepCard`, `StepFields`) | MODIFY | Add editors for criteria, manual checks, required objects, common mistakes, reference page | step JSON |
| **Live Assistant** (`app/(intern)/tasks/[id]`) | MODIFY | Run a session: camera, heartbeat, overlays, voice, manual checks | frames, speech → UI + API calls |
| ↳ Camera (`components/camera/*`) | IMPL | Back camera, capture, dark/blur check, `overlay` slot | MediaStream → JPEG frames |
| ↳ Heartbeat controller | NEW | Timing loop and guards (§6.3) | frame, step → API calls, decisions |
| ↳ Overlay renderer | NEW | Draw boxes/labels from normalized coords in camera slot; expire on step change or motion | `highlights[]` → Canvas |
| ↳ Voice adapter | NEW | `speak(text)`, `onUserSpeech()`; Live API backend with `speechSynthesis` fallback; captions always | text ↔ audio |
| ↳ Manual-check prompts | NEW | Yes/no confirmations for things the camera cannot see (e.g., "screw tightened") | tap → confirmation |
| **Task Tracker** (`app/admin` attempts, intern home) | IMPL + MODIFY | Progress, verification history with evidence, instructor override, completion report | session → views |

### 5.2 Backend — NestJS 12 API (`apps/api`)

| Module | Status | Responsibility | Key endpoints |
|---|---|---|---|
| **auth** | MODIFY | Verify Firebase ID token, load role, `RolesGuard` (keep) | — |
| **media** | IMPL + MODIFY | Upload, magic-byte/size/resolution checks; add `pdf` kind (page count, size limit) | `POST /media` |
| **ingestion** | NEW | Run PDF → workflow generation; track status `queued/processing/ready/failed` with retry | `POST /tasks/:id/generate`, `GET /tasks/:id/ingestion` |
| **tasks** (workflows) | IMPL + MODIFY | CRUD, reorder, publish validation (now also: every step has ≥1 mandatory criterion) | `/tasks`, `/tasks/:id/steps`, `/tasks/:id/publish` |
| **attempts** (sessions) | IMPL + MODIFY | Start/resume, current step, submissions, manual confirmations, completion; **fix `nextStepId`** | `/attempts`, `/attempts/:id/steps/:stepId/confirm` |
| **guidance** | NEW | Lightweight frame observation → phase + highlights + short message | `POST /attempts/:id/observe` |
| **verification** | NEW | Strict per-criterion judge + deterministic rule engine; persists result | `POST /attempts/:id/steps/:stepId/verify` |
| **report** | NEW | Aggregate session into a completion report | `GET /attempts/:id/report` |
| **live-token** | NEW | Mint ephemeral Gemini Live token, scoped to one session | `POST /live/token` |
| **gemini gateway** | NEW | One service wrapping `@google/genai`: model ids, timeouts, retries, structured-output schema, Zod re-validation, token/latency logging | internal |
| **repositories / storage** | MODIFY | Persistence seam: Postgres now → Firestore; SeaweedFS → GCS | internal |

### 5.3 Shared contracts (`packages/shared`)

Zod schemas for every payload, enums, media limits. **[MODIFY]** add: extended step schema, `VerificationCriterion`, `VerificationResult`, `ObservationResult`, `IngestionJob`, `SessionReport`. The same schemas are converted to JSON Schema for Gemini `responseSchema`, so the model output and the API contract cannot drift.

---

## 6. System workflows

### 6.1 Knowledge ingestion (manual → workflow)

```mermaid
sequenceDiagram
  actor E as Instructor
  participant W as Web (Studio)
  participant A as API
  participant S as Cloud Storage
  participant G as Gemini Flash
  participant D as Firestore
  E->>W: Create task, upload PDF
  W->>A: POST /media (pdf)
  A->>A: type/size/page checks
  A->>S: store original
  W->>A: POST /tasks/:id/generate {mediaId}
  A->>D: ingestion = processing
  A->>G: PDF + extraction prompt + responseSchema(Workflow)
  G-->>A: JSON workflow draft
  A->>A: Zod validate → normalise ids → lint (each step has criteria, page refs valid)
  alt invalid
    A->>G: one repair retry with validation errors
  end
  A->>D: steps saved on task (status draft), ingestion = ready
  W->>A: poll GET /ingestion
  E->>W: Review & edit steps/criteria
  E->>W: Publish
  A->>A: publish rules (≥1 step, each step ≥1 mandatory criterion)
  A->>D: status published (immutable version used by sessions)
```

Notes:
- The PDF is sent to Gemini directly (native PDF understanding: text + diagrams). No OCR service, no Document AI.
- For long manuals, the prompt asks for a two-level output (parts inventory + steps) in one call; >~30 pages is out of scope for the prototype.
- **Reference images:** each step records `referencePage`. The studio renders that page (pdf.js) so the expert can crop and attach a reference image via the existing step-media attach flow. Automatic cropping is not built.
- Generation is synchronous inside the request handler with a generous timeout (Cloud Run allows long requests), with status persisted so the UI can poll and the expert can retry. No job queue.

### 6.2 Session start / resume

1. Intern opens a published task → `POST /attempts` returns the in-progress attempt if one exists (already implemented), else creates it.
2. Client loads the full workflow once and caches it; the **API remains authoritative** for `currentStepId`.
3. Client requests a Live token (if voice mode is Live), starts camera, speaks the step-1 instruction, starts the heartbeat.

### 6.3 Proactive guidance loop (heartbeat)

```mermaid
flowchart TD
  T([tick every ~3 s]) --> P{paused, in-flight,<br/>or user speaking?}
  P -- yes --> T
  P -- no --> Q{frame usable?<br/>not dark/blurry}
  Q -- no --> RV[say: 'need a clearer view'<br/>(rate-limited)] --> T
  Q -- yes --> CH{changed since<br/>last frame?}
  CH -- no --> T
  CH -- yes --> OB[POST /observe<br/>frame + stepId + step memory]
  OB --> ST{response for<br/>current step?}
  ST -- no, stale --> T
  ST -- yes --> D{phase}
  D -- NOT_STARTED / IN_PROGRESS --> T
  D -- MISTAKE --> C[draw highlight + speak correction<br/>(said once per confirmed mistake)] --> T
  D -- UNCERTAIN --> R[speak angle hint<br/>(once confirmed)] --> T
  D -- READY_TO_VERIFY --> V[offer 'Check my step'<br/>POST /verify]
  V --> RE{rule engine result}
  RE -- APPROVED --> N[advance step, clear overlays,<br/>speak next instruction] --> T
  RE -- NEEDS_CONFIRMATION --> M[show manual checks] --> V
  RE -- REJECTED --> C
  RE -- INSUFFICIENT_EVIDENCE --> R
```

Rules the controller enforces (client side, ~150 lines of TS):
- **Single in-flight request**; ticks are skipped, never queued.
- **Change detection**: downscaled frame diff; unchanged scene → no API call (main cost control).
- **Stale discard**: every response carries `stepId`; ignored if the step changed.
- **Repetition suppression**: same correction not spoken twice within N seconds.
- **Silence by default**: `NOT_STARTED` and `IN_PROGRESS` produce nothing (except one reminder when idle); continuous observation ≠ continuous talking.
- **Step memory**: the client keeps the small `StepMemory` the server returns and sends it back with the next frame; it carries the previous state (for action recognition) and the confirmation count. No previous image is sent.
- **User wins**: user speech or a tap pauses the loop; questions go to Live (or a text answer).
- The user can also press **"Check my step"** at any time → goes straight to verify (also the fallback if the loop misbehaves in the demo).

The heartbeat is an application-level reasoning trigger, not a transport keep-alive.

### 6.4 Step verification and progression

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API (verification)
  participant G as Gemini Flash
  participant D as Firestore
  C->>A: POST /verify {frame, stepId, confirmations}
  A->>A: step == attempt.currentStepId ? else 409
  A->>S: store frame (evidence)
  A->>G: frame + reference images + step + criteria[] + responseSchema
  G-->>A: checks[{id, result, evidence, confidence}]
  A->>A: Zod validate; every criterion id answered? else UNCERTAIN
  A->>A: Rule engine → outcome
  A->>D: submission{status, aiResult, mediaId}
  alt APPROVED
    A->>D: currentStepId = next; completedAt if last
  end
  A-->>C: outcome + failed checks + correctiveInstruction
```

### 6.5 Completion and report

When the last step is approved, the API sets `status=completed`, `completedAt`, and `GET /report` returns per-step: attempts count, final evidence frame, check results, corrections given, manual confirmations, duration. Instructors can override any step decision from the Task Tracker; overrides are recorded and shown in the report.

---

## 7. AI architecture

Principle: **ingestion defines what should happen; the heartbeat decides when to look; verification decides whether it is correct; the voice only says things.** Each AI call has one job, a fixed schema, and no authority to change state.

### 7.1 Model roles

| Job | Model | Mode | Called by | Output |
|---|---|---|---|---|
| Manual → workflow | Gemini Flash (Pro if quality is insufficient on the demo manual) | single call, structured output, PDF input | API ingestion | `WorkflowDraft` |
| Frame observation, stage 1 (what is seen) | Gemini Live (`gemini-3.8-live`, default observer) or Gemini 3.5 Flash Lite (`/observe`, confirmations and fallback) | structured parts report, evidence before state, no expected result in the prompt | browser (Live, ephemeral token) / API (`/observe`) | `PartsReport` |
| Frame observation, stage 2 (judge) | Gemini 3.5 Flash Lite, text only, cached per state | structured output, temperature 0 | API (`judgeParts`) | criteria, mistakes, guide → `decide()` → `ObservationResult` |
| Step verification (judge) | Gemini 3.5 Flash (Flash Lite when busy), 1280 px photo | structured output, temperature 0 | API verification | `VerificationResult` |
| Voice | browser `speechSynthesis` (Gemini Live voice not used) | — | client voice adapter | speech; no state-changing tools |

Exact model ids and quotas must be confirmed in the team's Google Cloud project; they live in one config file in the Gemini gateway.

### 7.2 Knowledge representation (ingestion output)

```ts
Step {
  id, position, title, instruction,
  expectedResult,
  requiredObjects: string[],        // parts visible in this step
  requiredTools: string[],
  verificationCriteria: {
    id, type: 'object'|'quantity'|'position'|'orientation'|'sequence'|'outcome',
    condition: string,               // one observable, testable statement
    mandatory: boolean
  }[],
  manualChecks: string[],            // not camera-verifiable → user confirms
  commonMistakes: string[],          // drives proactive correction
  referencePage: number | null,
  referenceMediaIds: uuid[],         // cropped manual figures / expert photos
  dependsOn: stepId[]                // default: previous step
}
```

Ingestion prompt rules: each criterion must be **visually observable from one photo**; anything else becomes a `manualCheck`; `sequence` criteria are expressed as "state from step N still present" so they are checkable per frame.

### 7.3 Storage and retrieval

- Workflow = one task document with ordered steps (Firestore: `tasks/{id}` + `steps` subcollection, or embedded array — embedded is fine for ≤50 steps).
- **Retrieval is deterministic**: `currentStepId` → that step + reference media + the previous step's expected result (for sequence context). No embeddings, no vector store, no semantic search. Free-form user questions go to Live with the current step injected into its system instruction.

### 7.4 Visual perception

- Gemini's native image understanding; no custom CV, no MediaPipe in the prototype.
- Highlights use Gemini's normalized `box_2d` `[ymin, xmin, ymax, xmax]` in 0–1000, mapped to the canvas. Boxes are **advisory UI only**, never used for approval.
- Client-side quality gate (existing `quality.ts`: brightness/blur) filters frames before any model call.
- Reference images are sent with verification calls so similar-looking parts are compared against the manual, not guessed.

### 7.5 Reasoning — observation vs. verification

**Observation** (`/observe`, frequent, cheap) answers: *what is happening relative to this step?* Contract: `packages/shared/src/perception.ts`.
```ts
ObservationResult { stepId, phase: 'NOT_STARTED'|'IN_PROGRESS'|'MISTAKE'|'UNCERTAIN'|'READY_TO_VERIFY',
                    message: string|null, highlights: {label, box2d}[],
                    mistake: {kind: 'KNOWN'|'UNEXPECTED'|'PREMATURE', mistakeId: 'x1'|null, evidence}|null,
                    observedState, change: string|null, memory: StepMemory }
```
The model reports, per criterion, `SATISFIED | NOT_YET | VIOLATED | NOT_VISIBLE`. **An unsatisfied criterion is not a mistake**: `NOT_YET` (unfinished, nothing wrong) is separate from `VIOLATED` (wrong in a way continuing will not fix); when unsure the model must say `NOT_YET`. It also reports `stepStarted` (this step's own action has begun, compared with the previous step's result; conditions kept from earlier steps don't count), `activity`, the `change` since the previous observation (the recognised action), and at most one mistake:
- `KNOWN`: one of the step's `commonMistakes` (ids `x1…` in `StepContext.commonMistakes`);
- `PREMATURE`: the **next step's action** has been done or is being done (the next step is in the context, marked "not yet"); parts for later steps merely lying ready are not premature;
- `UNEXPECTED`: any other clear error; certainty `CLEAR` or `POSSIBLE` (POSSIBLE never corrects).

`decide()` (`apps/api/src/perception/decide.ts`, pure, unit-tested) turns that into a phase; first match wins:

| # | Condition | Phase | Message |
|---|---|---|---|
| 1 | a CLEAR mistake, or a VIOLATED mandatory criterion | `MISTAKE` once seen in N consecutive observations (N+1 for UNEXPECTED); `IN_PROGRESS` before | the correction, once |
| 2 | visibility POOR, or a mandatory criterion NOT_VISIBLE while not working | `UNCERTAIN` | view request, once at N |
| 3 | every mandatory criterion SATISFIED | `READY_TO_VERIFY` after N; `IN_PROGRESS` before | "Check my step", once |
| 4 | stepStarted, working, or a change since last time | `IN_PROGRESS` | — |
| 5 | otherwise | `NOT_STARTED` | one reminder at N |

N = `OBSERVE_CONFIRMATIONS` (default 2): higher means fewer false corrections and slower guidance. Unknown ids, labels and invalid boxes are dropped; a missing criterion is `NOT_VISIBLE`. It may suggest, never approve: `READY_TO_VERIFY` only offers verification.

**Verification** (`/verify`, rare, strict) answers: *does each criterion hold in this evidence?*
```ts
VerificationResult { stepId,
  checks: { criterionId, result: 'PASS'|'FAIL'|'UNCERTAIN', evidence: string, confidence: number }[],
  correctiveInstruction?: string }
```
Prompt rules: evaluate each criterion independently; cite what is visible; if the relevant region is occluded, out of frame or ambiguous → `UNCERTAIN` (never guess PASS). It is never asked "does this look correct?".

### 7.6 Validation and decision-making (rule engine)

Deterministic TypeScript, unit-tested, in the verification module:

```
if response invalid or any criterion missing        → INSUFFICIENT_EVIDENCE
if any mandatory check FAIL                         → REJECTED (corrective instruction)
if any mandatory check UNCERTAIN                    → INSUFFICIENT_EVIDENCE (request view)
if any mandatory check confidence < threshold       → INSUFFICIENT_EVIDENCE
if manualChecks not all confirmed                   → NEEDS_CONFIRMATION
else                                                → APPROVED (advance)
```

Implemented in `apps/api/src/verification/rules.ts` (`POST /api/attempts/:id/verify {stepId, confirmedManualChecks}`, on the latest pending photo of the current step). Manual confirmations are checked **before** the model call (same outcome, no wasted call). Confidence threshold: `VERIFY_MIN_CONFIDENCE` (default 0.6). Outcomes map to the submission: APPROVED → `approved` + advance (attempt `completed` after the last step), REJECTED → `rejected` with the fix as the note, otherwise it stays `pending`. Proof alone never advances. A model failure returns 502 and changes nothing. Verification does not reuse observation output.

Asymmetry is intentional: the engine is biased toward **false rejection over false acceptance** (FAR is the headline metric). Optional for the demo: require two consecutive PASS verdicts on different frames for high-risk criteria.

### 7.7 Guidance generation

- Text comes from: step instruction (on enter), `correctiveInstruction` / observation `message` (on mistakes), fixed templates (request view, step done, task done).
- **Voice adapter**: preferred backend is Gemini Live, given the text as a client-content turn to speak; fallback is `speechSynthesis`. Captions always rendered (also covers Sinhala/Tamil uncertainty).
- Live is configured with the current step in its system instruction so it can answer "what do I do now?", but it has no function tools that approve or advance. If it is asked "am I done?", it tells the user to tap "Check my step" or waits for the heartbeat.

### 7.8 Failure handling

| Failure | Behaviour |
|---|---|
| Gemini timeout / 5xx | 1 retry with backoff in gateway; heartbeat just skips the tick; verify returns `INSUFFICIENT_EVIDENCE` |
| Schema-invalid output | treated as UNCERTAIN; logged with raw output |
| Rate limit / quota | heartbeat backs off to 6 s; manual "Check my step" still works |
| Live disconnect | adapter falls back to speechSynthesis; session state unaffected (lives in API) |
| Bad generated step | expert edits before publish; publish blocks steps without criteria |

---

## 8. Data architecture

### 8.1 Where data lives

| Data | Store | Written by | Read by |
|---|---|---|---|
| Users, roles | Firebase Auth + `users/{uid}` | auth | auth guard |
| Original PDFs, reference images, evidence frames | Cloud Storage `media/{id}` | media, verification | Gemini gateway (bytes), web (signed URL) |
| Media metadata + check results | `media/{id}` | media | all |
| Task/workflow + steps + criteria | `tasks/{id}`, `tasks/{id}/steps/{stepId}` | ingestion, tasks | sessions, guidance, verification |
| Ingestion status | field on task (`ingestion: {status, error, attempts}`) | ingestion | studio |
| Session (attempt) + current step | `attempts/{id}` | attempts | client, report |
| Submissions + AI result + overrides | `attempts/{id}/submissions/{sid}` | verification, instructor | tracker, report, metrics |
| Live frames for observation | **not stored** (in-memory per request) | — | — |
| Live audio | not stored | — | — |
| Gemini call logs (latency, tokens, verdicts) | Cloud Logging (structured logs) | gateway | evaluation |

Published tasks are treated as **immutable**: editing a published task makes a new draft; attempts reference `taskId` + `taskVersion` so a session's criteria cannot change mid-run.

### 8.2 Entity model

```mermaid
erDiagram
  USER ||--o{ TASK : creates
  TASK ||--|{ STEP : contains
  STEP ||--o{ CRITERION : "verified by"
  STEP }o--o{ MEDIA : "reference"
  TASK ||--o| MEDIA : "source manual"
  USER ||--o{ ATTEMPT : runs
  TASK ||--o{ ATTEMPT : "executed as"
  ATTEMPT ||--o{ SUBMISSION : has
  SUBMISSION }o--|| STEP : for
  SUBMISSION ||--|| MEDIA : evidence
  SUBMISSION ||--o{ CHECK_RESULT : "aiResult.checks"
```

### 8.3 Data flow summary

```
PDF ──► Storage ──► Gemini ──► WorkflowDraft ──► Firestore(task) ──► expert edit ──► published
                                                                │
camera frame ─(not stored)─► /observe ─► Gemini ─► phase ───────┤ (client UI only)
                                                                │
evidence frame ─► Storage ─► /verify ─► Gemini ─► checks ─► rule engine ─► Firestore(submission, attempt)
                                                                                 │
                                                                    report / metrics
```

---

## 9. Technology stack

| Layer | Current code [IMPL] | Prototype target | Note |
|---|---|---|---|
| Monorepo | Turborepo + pnpm | same | — |
| Frontend | Next.js 16.5, React 19.3, MUI 9, TanStack Query 5 | same + pdf.js (studio), Canvas overlays | PWA manifest exists |
| Backend | NestJS 12, Express, Zod 4 | same + `@google/genai`, `firebase-admin` | modular monolith |
| Contracts | `@guidelens/shared` Zod | same, extended; `z.toJSONSchema` for Gemini schemas | Zod 4 has native JSON Schema export |
| AI | — | Gemini Flash (ingest/observe/verify), Gemini Live (voice) | ids in one config |
| DB | Postgres + TypeORM | **Cloud Firestore** | via repository seam |
| Files | SeaweedFS | **Cloud Storage for Firebase** (Blaze plan) | via storage seam |
| Auth | cookie sessions | **Firebase Authentication** | roles in user doc |
| Hosting | Docker Compose | **Cloud Run** (api + web) | Dockerfiles exist |
| Secrets | `.env` | **Secret Manager** → Cloud Run env | Gemini key never in client |
| Tests | Vitest unit + e2e, supertest | same; + rule-engine unit tests; + FAR eval script | Playwright optional |
| Observability | Nest logger | Cloud Logging structured logs | no extra APM |

Explicitly **not** used: vector DB, Document AI, BigQuery, Pub/Sub/queues, Redis, custom CV models, MediaPipe (optional later), microservices.

---

## 10. Architecture decisions (ADR summary)

| ADR | Decision | Alternatives | Trade-off accepted |
|---|---|---|---|
| 1 | Modular monolith | microservices | Can't scale modules independently — irrelevant for a prototype |
| 2 | Real-time loop in browser, decisions in API | server-side frame streaming | Client logic must be careful (guards); state stays safe server-side |
| 3 | Structured workflow retrieval, no RAG | vector DB over manual chunks | Free-form manual Q&A limited to what is in steps; acceptable |
| 4 | Two-tier vision: cheap observe, strict verify | single model call per tick that also approves | Two prompts to maintain; gives cost control and a hard approval gate |
| 5 | Deterministic rule engine owns progression | let model output `advance` | Some extra UNCERTAIN loops; protects FAR |
| 6 | Live = voice only, with TTS fallback | Live with function calls driving the session | Less "agentic" demo; much lower demo risk |
| 7 | Zod schema = API contract = Gemini responseSchema | hand-written JSON schemas | Must keep schemas within Gemini's supported JSON-Schema subset |
| 8 | Synchronous ingestion with persisted status | job queue / Cloud Tasks | Long request (~30–90 s); fine for one expert at a time |
| 9 | Build AI on current Postgres, then port to Firestore | migrate first | Some throwaway TypeORM code; unblocks AI work immediately |
| 10 | Keep instructor override | AI-only approval | Extra UI path; essential safety net and a FAR ground-truth source |

---

## 11. Limitations and risks

Measured on the prototype (December 2026). The evidence is in §14.

- **Verification ceiling:** only visually observable criteria can be checked: presence, count, position, orientation and visible outcome. Torque, hidden fasteners and internal defects go to manual checks.
- **Tiny parts:** the regular looks (Live, and Flash Lite on a 640 px frame) often cannot see small parts such as a crystal or an SMD LED. "Check my step" uses a 1280 px photo and does see them. A look that cannot see a part now counts as inconclusive rather than "not done" (§14).
- **Latency depends on Gemini's load.** On a normal day:
  - a Live report takes 2–3 s, plus the judge (1.5–3 s, or 0 when cached);
  - a Flash Lite look takes about 5 s;
  - a check takes 6–10 s.

  On 2026-12-09 evening, Flash Lite returned 503 on about half its calls and took 5–11 s otherwise. Our own retries and timeouts no longer multiply such delays: looks fail fast and are not retried, and a hanging Flash check hands over to Flash Lite after 25 s. A faster model cannot be substituted: `gemini-2.5-flash-lite` is closed to new users.
- **Overloaded Gemini (no in-app fix):** when Flash Lite is down, the Live judge is down too (it uses Flash Lite), and guidance pauses until Gemini recovers. Approval still works through the Flash check.
- **Guidance is periodic, not continuous tracking.** Graphics follow a moving part locally between looks (`flow.ts`). After a large camera move they wait for the next look.
- **Quotas:** the free tier allows about 500 Flash Lite calls a day (one 4-minute video run uses 40–60) and 20 Flash calls (checks). Live has no daily cap, but a 65K tokens-per-minute limit, which means 3–4 users at once.
- **Generated workflow quality** depends on the manual. An expert must review the steps before publishing.
- **Data and login are not on Firebase yet.** The deployed app uses Cloud SQL Postgres and the app's own email/password sessions. Firestore and Firebase Auth remain planned (§2). Cloud Storage, Cloud Run, Secret Manager and Firebase Hosting are in use.

---

## 12. Implementation status

| Area | Status |
|---|---|
| Knowledge ingestion (PDF → draft steps, expert review, publish) | ✔ Gemini 3.5 Flash, Zod-validated, status saved and polled |
| Workflow editor (steps, criteria, manual checks, media) | ✔ |
| Attempts, resume, step progression (advances only on an approved check) | ✔ |
| Camera, quality gate, heartbeat (change-driven looks, single flight, pauses) | ✔ |
| Observer: Gemini Live (default) plus Flash Lite confirmations, cross-check every 15 s, fallback | ✔ (`?observer=live`; `heartbeat` = Flash Lite only) |
| Two-stage look (parts report → text judge) with deterministic mistake priority | ✔ |
| Spatial guidance: boxes, arrows, markers, red mistake marker, local point tracking | ✔ (canvas, `components/live/guidance/`) |
| Verification judge plus rule engine ("Check my step", manual confirmations) | ✔ |
| Voice (`speechSynthesis`: queue, no repeats, captions) | ✔; Gemini Live voice not built |
| Completion report | Partial: "Task complete" screen only, no per-step report |
| Deployment: Cloud Run, Cloud SQL, Cloud Storage, Secret Manager, Firebase Hosting | ✔ `deploy/deploy.sh` (§13) |
| Firestore and Firebase Auth | ✗ planned |
| Video ingestion | Phase 2 |

## 13. Deployment

The steps and limits are in [deploy/README.md](../deploy/README.md).

```
Browser ──► Firebase Hosting (one domain)
              ├─ /api/** ──► Cloud Run guidelens-api (NestJS) ──► Cloud SQL Postgres · Cloud Storage · Gemini API
              └─ **      ──► Cloud Run guidelens-web (Next.js standalone)
Browser ──► Gemini Live API directly (short-lived token issued by the api)
```

- One domain, so the session cookie is first-party. Hosting forwards only `__session`, which is why the api runs with `SESSION_COOKIE_NAME=__session`.
- Secrets (Gemini key, database password, Cloud Storage HMAC keys, demo password) are kept in Secret Manager and mounted into Cloud Run.
- Migrations run when the api starts. Demo users are created by a Cloud Run job (`guidelens-seed`).
- Hosting proxies a request for at most 60 s. Manual generation can take longer, so the web app then follows the saved status.

## 14. Evaluation evidence (what was demonstrated)

All of these runs were driven end to end through the real app, using headless Chrome on a recorded video at natural speed. The full logs are in [spatial-guidance/README.md](spatial-guidance/README.md) §21–22.

| Run | Input | Result |
|---|---|---|
| Arduino run 3 | Nano assembly video, 11 steps | Step 1 approved 8.5 s after the part was placed. Verify correctly rejected an early "ready" caused by an intro shot of the finished board. |
| Arduino run 5 | Same video, Live + Flash Lite | Steps 1–2 approved in the 2-minute video. When Flash Lite failed (503), Live answered and guidance continued. No false mistakes and no wrong arrows. |
| Arduino runs 6–8 | Slower 218 s video with a camera rotation | Gemini was degraded (503s, 5–11 s answers): 1–2 steps per run. This exposed and fixed two problems: Flash Lite, blind to a tiny part, cancelled Live's "looks done"; and our retries stretched slow calls up to about 73 s (looks) and about 3 min (checks). |
| Finger tests (runs 1–3, real camera) | Raise and fold fingers | Part-level arrows, the red wrong-finger marker with deterministic priority, and two-look confirmation. |

**Not yet demonstrated:**
- A wrong placement in the Arduino video (the red marker on a real object).
- A full 11-step run in one session.
- A real-camera Arduino run.
- A false-acceptance-rate measurement on a photo set.
