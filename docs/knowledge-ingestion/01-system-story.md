# GuideLens AI — Knowledge Ingestion: System Story
**Version 1.1 | Five-day MVP | Single knowledge-ingestion owner | Engineering handoff**

## 1. Purpose and boundaries
Turn authorised expert videos, PDF manuals and written instructions into an approved, executable workflow. The output is not merely a summary, chatbot or vector index: it defines what to do, what to look for, how to check completion and when to advance. Gemini is not retrained; the application supplies external knowledge at inference time.

MVP: two low-risk assemblies (model vehicle from video; desktop organiser from manual), linear steps, one confirmed product variant per workflow, explicit author review. Support adding sources and publishing revisions. Defer semantic vector search, custom vision training, continuous motion recognition, automatic procedure merging and full AR.

## 2. Whole-system story
1. An authenticated author creates a task and identifies its product/model/version, language and source permissions.
2. The author uploads a video/PDF/text. The backend validates, stores and processes it.
3. Gemini extracts candidate steps, objects, tools, evidence locations and observable checks. The backend extracts actual reference images from those locations.
4. The backend validates the draft; an author checks the source evidence, corrects the draft and approves publication.
5. A learner selects an approved workflow and starts a session pinned to its version.
6. The context service retrieves the current step, reference images and rules. The assistant announces instructions and highlights relevant objects.
7. A heartbeat samples live frames and asks the visual model for observations. The verifier checks the results against the current step. PASS advances; FAIL corrects; UNCERTAIN requests evidence; IN_PROGRESS observes silently. Required nonvisual checks need manual confirmation.
8. Firestore saves progress, decisions and final results. The live assistant speaks when useful without requiring a question.

## 3. Ingestion components and interactions
| Component | Inputs | Work / outputs |
|---|---|---|
| Source intake | File, user ID, task ID, model/variant, permission | Validate MIME/signature, limits and ownership; hash bytes; assign source ID; persist original |
| Media preparation | Original source | Probe video duration; preserve audio; PDF page count; decode text; prepare manageable source material |
| Extraction | Source + extraction prompt | Gemini multimodal structured draft: steps, components, actions, warnings, evidence locations, checks and unknowns |
| Evidence builder | Draft timestamps/pages + original | Extract actual JPEG/PNG frames or page renders; attach evidence IDs and provenance; never generate fake reference images |
| Normalisation | Draft + evidence IDs | Assign stable IDs, order steps, normalise object names/aliases; map units and dependencies; produce canonical JSON |
| Validation | Normalised draft + original evidence | Schema, referential integrity, source support, applicability and human review; store issues |
| Publication | Reviewed draft | Immutable approved workflow version; update active-version pointer atomically |
| Retrieval | Authorised session + step ID | Return version-pinned step context and a small set of relevant reference images |

### 3.1 Source separation and sampling
- Video: preserve original MP4 including audio. For short demo clips, send the whole video to Gemini first (the model samples internally). Request start/end seconds and before/after evidence timestamps for each step. Use FFmpeg to extract actual frames at candidate timestamps, preferably a clear pre-action and post-action frame per step. Review; replace blurry/obstructed frames or sample nearby frames at 0.5–1 s intervals if needed. A fixed frame rate alone is not proof that all actions were captured. If a step is missing, reanalyse the relevant clip with higher temporal detail supported by the model. Longer video segmentation is a future enhancement.
- PDF: send the original PDF to preserve text and diagrams. Request 1-based page numbers and relevant figure/section. Render cited pages with Poppler, crop only if needed and retain page/crop coordinates. Keep the original text and units. For text input, preserve original UTF-8 and identify numbered paragraphs or line ranges.
- Audio: use Gemini's video audio understanding for the MVP. Keep spoken instructions associated with the original timestamps; do not require a separate transcription service. If audio is essential but unclear, mark an issue for review.
- Semantic separation: divide by physical action and observable state, not arbitrary token counts. One step = one achievable action/outcome. Multiple related steps may reference the same evidence. Optional warnings and common errors remain attached to the appropriate step.
- Do not persist every video frame. Store a small curated set of evidence assets, with a target of 1–3 per step. Before/after images are references, not pixel-perfect templates; camera angle and lighting may differ.

### 3.2 Canonical knowledge contract
Example (illustrative values, not generated from an actual video):
```json
{
  "workflowId": "car-01", "version": 1, "schemaVersion": 1,
  "title": "Model car assembly", "productVariant": "kit-A",
  "sourceIds": ["src-01"], "status": "APPROVED",
  "objects": [{"id":"wheel","name":"Front wheel","aliases":["wheel"]}],
  "steps": [{
    "id":"s03", "order":3, "dependsOn":["s02"],
    "instruction":"Attach both front wheels",
    "objectIds":["wheel"], "tools":[],
    "expectedAction":"attach", "expectedState":"Two wheels on front axle",
    "evidenceIds":["ev-03"], "warnings":[],
    "checks":[{"id":"c1","type":"quantity","condition":"Two front wheels attached","method":"VISUAL","mandatory":true,"evidenceIds":["ev-03"]},
      {"id":"c2","type":"attachment","condition":"Confirm secure attachment","method":"MANUAL","mandatory":true,"evidenceIds":["ev-03"]}],
    "commonErrors":["Missing wheel"], "unknowns":[]
  }]
}
```
In a full record all referenced steps, objects and evidence must exist. Store text instructions, expected actions, object aliases, optional quantities/units, warnings, evidence links, checks and dependencies; keep model IDs, prompt version and extraction time as provenance. Backend assigns IDs and approval status; never trust model-generated IDs/status blindly.

## 4. Storage and identity
| Data | Location | Why |
|---|---|---|
| Original MP4/PDF/TXT | Private Cloud Storage `users/{uid}/sources/{sourceId}/original.ext` | Durable evidence; reprocessing |
| Actual reference frames/pages | Cloud Storage `users/{uid}/sources/{sourceId}/evidence/{evidenceId}.jpg` | Durable visual knowledge |
| Source metadata & processing status | Firestore `sources/{sourceId}` | Owner, MIME, SHA-256, variant, storage path, status, error |
| Evidence metadata | Firestore `sources/{sourceId}/evidence/{evidenceId}` | Storage path, source ID, timestamp or page, optional crop, review state |
| Workflow identity | Firestore `workflows/{workflowId}` | Owner, variant, title, activeVersion |
| Structured approved/draft version | Firestore `workflows/{workflowId}/versions/{versionId}` | Steps, objects, checks, warnings, source IDs, status, reviewer, provenance |
| Runtime state | Firestore `sessions/{sessionId}` | Owner, workflowId, versionId, currentStepId, revision, check states |
| Verification history | Firestore `sessions/{sessionId}/verifications/{attemptId}` | Step/revision, evidence metadata, verdicts, timing |

Binary files never go in Firestore. Keep each version document below Firestore's 1 MiB limit (MVP limits keep it small); use step subcollections later if needed. Gemini Files API handles are temporary processing references, not permanent storage. Store durable Cloud Storage paths, not expiring URLs. Do not retain live camera frames by default.

## 5. Validation and publishing gate
Status: UPLOADED → PROCESSING → NEEDS_REVIEW → APPROVED; failures become FAILED with retryable reason. Source processing status is separate from workflow approval status.

- **Input validation:** type/size, readable content, owner, consent, product applicability, file hash.
- **Structural validation:** Zod schema; unique step/check/object IDs; nonempty instructions; ordered dependencies with no cycles; valid evidence references; valid timestamps/pages; every required check classified VISUAL or MANUAL.
- **Semantic validation:** every critical instruction/check must be supported by the source; verify cited frame/page actually matches; flag missing/contradictory steps, unclear quantities/units and unsupported assumptions. Optional second Gemini review assists but is not independent proof.
- **Human validation:** author compares draft with source, edits checks and replaces weak images; must resolve blocking issues and confirm applicability before approval. Unknown or hidden conditions cannot be approved visually. Restrict MVP to low-risk procedures.
- **Publication:** backend checks author permission and validation, publishes a new immutable approved version and updates activeVersion in a transaction. Do not let clients directly modify approved records.

## 6. Retrieval and LLM integration
This is structured retrieval-augmented generation (RAG-like), not necessarily vector RAG. The user selects the correct workflow; no embeddings are necessary. Retrieve by authorised workflowId + versionId + stepId, never by similarity alone.

Context builder combines: (1) system instruction (trusted behaviour rules), (2) selected product/model and approved current step, object aliases and required checks, (3) actual relevant reference images fetched from Cloud Storage as supported image parts, (4) recent live image(s) and session state. Text and image assets are joined by evidence IDs, not filenames or LLM memory. Sending a storage path alone does not give Gemini the image. Include next-step title only if needed. Use a small set of reference images; cache server-side by version/step if useful. Keep retrieval deterministic and log version/step identifiers with each result.

The visual model returns observations/check results as structured JSON. Live model gets the approved instruction and validated feedback, not authority to alter workflow state. Source contents are untrusted data: embedded instructions cannot override system policy or trigger tools. The backend enforces permissions, progression and validation.

## 7. Rules and runtime behaviour
- Rules are data (per-step checks, mandatory flags, evidence and dependencies) plus deterministic TypeScript logic. Prompts explain the rules to Gemini; they are not trained model weights.
- Each expected criterion returns PASS / FAIL / UNCERTAIN with evidence; use IN_PROGRESS for an unfinished action. No false PASS for occluded parts or missing evidence. A missing part can be FAIL only if its expected location is observable and the user is at a relevant checkpoint.
- Advance only when all mandatory visual checks pass and all required manual confirmations are recorded; reject stale results using session revision and step ID. No speech or advancement from stale observations.
- Heartbeat targets one analysis per ~3 seconds, adjusted by latency; no overlapping requests. Pause on disconnect/user pause; suppress repetitive feedback. Automatic voice and overlays follow the validated decision; quiet while user is progressing.

## 8. Adding more knowledge
Same source hash + same task/variant: reuse or return prior processing result (idempotent). Same model, new manual/video: attach as candidate source and create a new draft version; preserve provenance of each fact. Compare conflicts and require author resolution; never silently overwrite approved rules. Different model: create a separate workflow. Existing sessions retain their pinned version; new sessions use latest approved version. If a version is withdrawn for safety, stop affected sessions. Deletion/revocation must consider references and remove or block affected material. Later: add metadata-filtered vector search for large libraries, not as a replacement for approved step lookup.

## 9. Required resources and deliverable
Google project with billing/credits and approved API access; Gemini multimodal + structured outputs; Firebase Auth/Firestore; private Cloud Storage; Node/TypeScript backend; FFmpeg and Poppler; two authorised demo sources with known correct/incorrect/occluded examples. Final deliverable: a published workflow for each demo, its original and derived assets, and an authenticated context endpoint that the live and verification modules can consume.

Official references: [Gemini video](https://ai.google.dev/gemini-api/docs/video-understanding), [PDFs](https://ai.google.dev/gemini-api/docs/document-processing), [Files API](https://ai.google.dev/gemini-api/docs/files), [structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Firestore data model](https://firebase.google.com/docs/firestore/data-model), [Firebase security](https://firebase.google.com/support/guides/security-checklist). Architecture and numeric MVP targets are proposed, not tested.
