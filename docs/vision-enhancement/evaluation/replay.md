# Replay protocol preparation

In apps/web set REPLAY_FRAMES to an external browser export, REPLAY_MARKS to labeled action intervals in seconds and REPLAY_OUT to a private output path. Run node node_modules/vitest/vitest.mjs run --config scripts/vitest.replay.config.mts. Record REPLAY_ANSWER_MS, REPLAY_HISTORY and REPLAY_HEARTBEAT for comparisons. Verify nonempty inputs and output counts. replay-heartbeat.replay.ts returns silently without frames. It uses a simulated clock and mocked inference, suitable for action coverage and scheduling only.

For separately budgeted inference inspect apps/api/scripts/live-eval/ and docs/visual-perception/clip{1,2}-step2-truth.json. Keep known clips for development. Apply [validation rules](../VALIDATION-RULES.md) before collecting independent results.
