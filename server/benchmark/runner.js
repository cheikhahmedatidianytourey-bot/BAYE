import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function validateCases(cases) {
  if (!Array.isArray(cases)) throw new TypeError("Benchmark cases must be an array");
  const ids = new Set();
  return cases.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        typeof item.id !== "string" || !item.id.trim() ||
        typeof item.category !== "string" || !item.category.trim() ||
        typeof item.prompt !== "string" || !item.prompt.trim()) {
      throw new Error(`Invalid benchmark case at index ${index}`);
    }
    if (ids.has(item.id)) throw new Error(`Duplicate benchmark id: ${item.id}`);
    ids.add(item.id);
    return {
      id: item.id,
      category: item.category,
      prompt: item.prompt,
      criteria: Array.isArray(item.criteria) ? item.criteria : [],
      reference: item.reference ?? null
    };
  });
}

function caseSignature(row) {
  return JSON.stringify({
    id: row.id,
    category: row.category,
    prompt: row.prompt,
    criteria: row.criteria ?? [],
    reference: row.reference ?? null
  });
}

function caseSetFingerprint(rows) {
  return crypto.createHash("sha256")
    .update(rows.map(caseSignature).sort().join("\n"))
    .digest("hex");
}

function hasCompleteHumanReview(row) {
  return row.status === "reviewed" &&
    Number.isInteger(row.score) && row.score >= 0 && row.score <= 5 &&
    typeof row.reviewer === "string" && row.reviewer.trim().length > 0 &&
    typeof row.reviewedAt === "string" && Number.isFinite(Date.parse(row.reviewedAt)) &&
    typeof row.sourceNotes === "string" && row.sourceNotes.trim().length > 0;
}

export function createRun(cases, options = {}) {
  const validated = validateCases(cases);
  const answers = options.answers ?? {};
  return {
    schemaVersion: 1,
    runId: options.runId ?? crypto.randomUUID(),
    createdAt: options.createdAt ?? new Date().toISOString(),
    mode: options.mode ?? "manual-review",
    caseSetFingerprint: caseSetFingerprint(validated),
    note: "A human-review score is a rubric, not factual proof. Complete reviewer, date and source notes for every reviewed case.",
    results: validated.map(c => ({
      ...c,
      answer: typeof answers[c.id] === "string" ? answers[c.id] : "",
      score: null,
      reviewer: "",
      reviewedAt: null,
      sourceNotes: "",
      status: "pending"
    }))
  };
}

export function summarize(run) {
  const rows = Array.isArray(run?.results) ? run.results : [];
  const reviewed = rows.filter(hasCompleteHumanReview);
  const categories = {};
  for (const row of rows) {
    const category = typeof row.category === "string" ? row.category : "uncategorized";
    const bucket = categories[category] ?? { total: 0, reviewed: 0, scoreSum: 0 };
    bucket.total++;
    if (hasCompleteHumanReview(row)) {
      bucket.reviewed++;
      bucket.scoreSum += row.score;
    }
    categories[category] = bucket;
  }
  return {
    runId: run?.runId ?? null,
    total: rows.length,
    reviewed: reviewed.length,
    unreviewed: rows.length - reviewed.length,
    meanScore: reviewed.length
      ? Number((reviewed.reduce((sum, row) => sum + row.score, 0) / reviewed.length).toFixed(2))
      : null,
    categories: Object.fromEntries(Object.entries(categories).map(([name, bucket]) => [
      name,
      {
        ...bucket,
        meanScore: bucket.reviewed
          ? Number((bucket.scoreSum / bucket.reviewed).toFixed(2))
          : null
      }
    ]))
  };
}

export function compareRuns(baseline, current) {
  const a = Array.isArray(baseline?.results) ? baseline.results : [];
  const b = Array.isArray(current?.results) ? current.results : [];
  const aCases = a.map(caseSignature).sort();
  const bCases = b.map(caseSignature).sort();
  const sameCases = aCases.length === bCases.length &&
    aCases.every((signature, index) => signature === bCases[index]);
  const aReviewed = a.filter(hasCompleteHumanReview).map(row => row.id).sort();
  const bReviewed = b.filter(hasCompleteHumanReview).map(row => row.id).sort();
  const sameReviewedCases = sameCases && aReviewed.length > 0 &&
    aReviewed.length === bReviewed.length &&
    aReviewed.every((id, index) => id === bReviewed[index]);
  const sa = summarize(baseline);
  const sb = summarize(current);
  return {
    baseline: sa,
    current: sb,
    comparable: sameCases,
    scoreComparable: sameReviewedCases,
    deltaMeanScore: sameReviewedCases && sa.meanScore !== null && sb.meanScore !== null
      ? Number((sb.meanScore - sa.meanScore).toFixed(2))
      : null,
    warning: !sameCases
      ? "Case sets differ; score comparison is disabled."
      : !sameReviewedCases
        ? "The same cases must have complete human reviews in both runs before comparing scores."
        : "Scores are human-review rubric results, not factual proof."
  };
}

export function writeRun(run, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, JSON.stringify(run, null, 2) + "\n", { flag: "wx" });
  return destination;
}
