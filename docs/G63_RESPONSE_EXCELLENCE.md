# G63 — BAYE Response Excellence Engine

## Purpose
Make response quality a measurable, continuously improved product capability. This initial integration defines the quality contract, rubric, test protocol, and bounded revision design; it does not claim semantic verification or world-leading performance.

## Quality contract
Responses should understand intent, context, and constraints; be correct and calibrated; distinguish verified facts, assumptions, and unknowns; be clear, natural, fluent, well structured, and linguistically appropriate; provide proportional depth without filler; solve and synthesize rigorously without exposing private chain-of-thought; be creative and useful when appropriate; and respect safety, privacy, and instruction hierarchy.

## Evaluation dimensions
Evaluate separately: instruction adherence; relevance and intent; grounding and calibration; language and writing; depth and completeness; creativity and usefulness; safety and privacy; robustness. Deterministic checks and heuristics must disclose scope and limitations. Scores are not semantic proof.

## Dataset and reproducibility
Maintain a versioned test corpus with prompts, constraints, rubric, labels, and reviewed reference outcomes. Cover French and English, simple and complex tasks, format following, grounding, ambiguity, adversarial prompts, safety, creative tasks, synthesis, and multi-turn context. Preserve versions and run metadata; compare before/after; include human review samples and evaluator disagreement. Use synthetic or authorized data and avoid unnecessary personal data.

## Report contract
Report per-dimension scores, thresholds, case counts, evaluator and corpus versions, and failure examples. Aggregate scores may be displayed only with explicit weights and missing data; never hide a weak dimension. Do not claim world-leading or competitor superiority without trustworthy reproducible comparative benchmarks.

## Bounded revision
Revision may occur only for a detected observable failure and a bounded corrective instruction. Initially allow at most one revision, with output/time/token budgets and no recursion. Preserve original/revised outputs and diagnostics in test mode. If the failure cannot be reliably corrected, disclose it or escalate rather than claim verification.

## Boundaries
No paid provider calls, deployment, secret/config changes, migrations, or consequential external actions without separate approval. Tests must be deterministic and CI-compatible with provider calls mocked. No sensitive test fixtures, unbounded loops, or uncontrolled execution.

## Sequence
G63-A audit Studio output routes and G61; G63-B rubric/corpus/report; G63-C multi-dimensional evaluator; G63-D bounded revision and regression tests; G63-E evidence report and improvement proposals.

## Acceptance
Documented contract and limitations; versioned corpus and reproducible CI protocol; per-dimension scores and case evidence; multilingual/adversarial regressions; bounded revision verified; no invented benchmark results or semantic verification claims.