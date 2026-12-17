# Engineering principles and tools

Use the existing modular monolith, scheduler, Gemini client, schemas and verification rules. Begin each case with one observed failure and a testable hypothesis. Follow [prior research](research/history.md) → requirements and tests → isolated implementation → independent evaluation → diagnosis → improvement or rejection → revalidation → integration. Prefer existing solutions and small, reversible comparisons. Change one major factor per run where practical. Stop at the recorded time, compute or API limit.

## Technology choices

| Technology | Role and adoption |
| --- | --- |
| TypeScript, Node.js, Next.js, NestJS, existing Gemini integration | Main app and existing replay and test paths |
| Git worktrees, Codex sessions, Markdown, JSON, CSV | Coordination, isolated code, manifests and reports |
| Vitest | Existing deterministic tests and scheduling replay |
| Python with pytest | Optional isolated experiment and tests, with a pinned virtual environment |
| OpenCV, FFmpeg and ffprobe | Optional local extraction, crops, geometry, timestamp inspection and webcam input conversion |
| NumPy and scikit-learn | Optional numerical evaluation and lightweight learning |
| PyTorch | Only for a shortlisted pretrained model that needs it. Verify code and weight licenses, memory and target-device performance |
| Playwright and Chromium | Optional isolated browser replay after checking the native harness. Pin versions when used |

Introduce experimental packages in their owning experiment, outside the application dependency graph. Use a thin adapter only when a comparison requires it. Skip agent orchestration libraries, Kubernetes, new services and additional production databases for this phase. Keep public interfaces stable and obtain explicit review for any necessary backward-compatible database migration. See [research and tool references](research/shortlist.md).
