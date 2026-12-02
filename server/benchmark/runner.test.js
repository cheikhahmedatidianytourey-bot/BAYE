import test from "node:test";
import assert from "node:assert/strict";
import { validateCases, createRun, summarize, compareRuns } from "./runner.js";

const cases = [
  { id: "T1", category: "accuracy", prompt: "test", criteria: ["cite"] },
  { id: "T2", category: "local", prompt: "question", criteria: ["qualify"] }
];

function markReviewed(row, score = 4) {
  row.score = score;
  row.reviewer = "human-reviewer";
  row.reviewedAt = "2026-12-02T15:00:00.000Z";
  row.sourceNotes = "Sources checked; limitations recorded.";
  row.status = "reviewed";
}

test("validates structure and duplicate identifiers", () => {
  assert.equal(validateCases(cases).length, 2);
  assert.throws(() => validateCases([...cases, { ...cases[0] }]), /Duplicate/);
  assert.throws(() => validateCases([{}]), /Invalid/);
  assert.throws(() => validateCases([null]), /Invalid/);
});

test("run records answers without automatic scores", () => {
  const run = createRun(cases, { runId: "run-a", answers: { T1: "answer" } });
  assert.equal(run.results[0].answer, "answer");
  assert.equal(run.results[0].score, null);
  assert.equal(run.results[0].status, "pending");
  assert.match(run.caseSetFingerprint, /^[a-f0-9]{64}$/);
});

test("summary counts only complete human reviews", () => {
  const run = createRun(cases);
  run.results[0].score = 4;
  run.results[0].status = "reviewed";
  const incomplete = summarize(run);
  assert.equal(incomplete.reviewed, 0);
  assert.equal(incomplete.unreviewed, 2);
  markReviewed(run.results[0], 4);
  const complete = summarize(run);
  assert.equal(complete.reviewed, 1);
  assert.equal(complete.meanScore, 4);
  assert.equal(complete.unreviewed, 1);
});

test("review requires a valid score, reviewer, date and source notes", () => {
  const run = createRun(cases);
  markReviewed(run.results[0], 6);
  assert.equal(summarize(run).reviewed, 0);
  markReviewed(run.results[0], 5);
  run.results[0].reviewedAt = "not-a-date";
  assert.equal(summarize(run).reviewed, 0);
  run.results[0].reviewedAt = "2026-12-02T15:00:00.000Z";
  run.results[0].sourceNotes = " ";
  assert.equal(summarize(run).reviewed, 0);
});

test("run comparison refuses different case sets", () => {
  const baseline = createRun(cases);
  const changedCases = createRun([{ ...cases[0], prompt: "changed prompt" }, cases[1]]);
  markReviewed(baseline.results[0], 2);
  markReviewed(changedCases.results[0], 5);
  const result = compareRuns(baseline, changedCases);
  assert.equal(result.comparable, false);
  assert.equal(result.scoreComparable, false);
  assert.equal(result.deltaMeanScore, null);
});

test("run comparison requires the same reviewed cases", () => {
  const baseline = createRun(cases);
  const current = createRun(cases);
  markReviewed(baseline.results[0], 2);
  markReviewed(current.results[1], 5);
  const result = compareRuns(baseline, current);
  assert.equal(result.comparable, true);
  assert.equal(result.scoreComparable, false);
  assert.equal(result.deltaMeanScore, null);
});

test("run comparison exposes delta for identical reviewed cases", () => {
  const baseline = createRun(cases);
  const current = createRun(cases);
  markReviewed(baseline.results[0], 2);
  markReviewed(current.results[0], 3);
  const result = compareRuns(baseline, current);
  assert.equal(result.comparable, true);
  assert.equal(result.scoreComparable, true);
  assert.equal(result.deltaMeanScore, 1);
});
