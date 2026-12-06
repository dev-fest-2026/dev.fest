---
name: guidelens-demos
description: GuideLens AI planned competition demos — model vehicle (video input) and small furniture (PDF input)
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-05T14:15:06.270Z
---

Two low-risk, visually verifiable demos together cover all 9 core features:

1. **Mechanical model vehicle assembly** — input: expert demo video. Steps: identify parts → select chassis/axle (highlight) → attach axle → detect wrongly positioned axle → wheels → final inspection. Key moment: intentionally attach a part wrong; AI flags and explains it UNPROMPTED. Shows knowledge preservation, training, QC.
2. **Small furniture assembly** (desktop organiser / small box / mini shelf) — input: PDF manual with diagrams. Manual→workflow, recognise panels/fasteners, highlight panel, detect wrong orientation, check mounting points, track stages. Shows interactive manuals, after-sales support.

Demo script also: upload video + PDF, generate editable procedure, spoken instructions, correct & re-verify, final progress report. Related: [[guidelens-critical-parts]].
