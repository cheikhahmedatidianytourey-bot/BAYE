# G71 — Benchmark harness
Initial offline implementation: case validation, run capture, manual-review fields, summaries and comparisons.

Starter cases are not the full 200-question benchmark or independently validated. No provider calls or answers are produced automatically. A 0–5 reviewer score is a rubric, not factual proof. Senegal-specific, current-official and Wolof cases require source/native validation.

Use Node to import server/benchmark/runner.js: validateCases(cases), createRun(cases,{answers}), summarize(run), compareRuns(a,b). Reviewers fill score (0–5), reviewer, reviewedAt, sourceNotes and status. writeRun writes with exclusive creation (no overwrite).
