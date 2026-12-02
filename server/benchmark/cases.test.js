import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateCases } from "./runner.js";

const corpus = JSON.parse(await readFile(new URL("./cases.json", import.meta.url), "utf8"));

test("G71-B corpus is versioned, structurally valid and has unique IDs", () => {
  assert.equal(corpus.schemaVersion, 1);
  assert.ok(Array.isArray(corpus.cases));
  assert.ok(corpus.cases.length >= 40);
  const validated = validateCases(corpus.cases);
  assert.equal(validated.length, corpus.cases.length);
  assert.equal(new Set(validated.map(item => item.id)).size, validated.length);
  for (const item of validated) {
    assert.ok(item.prompt.length >= 20, item.id + ": prompt too short");
    assert.ok(item.criteria.length >= 2, item.id + ": at least two review criteria required");
  }
});

test("G71-B covers core product, safety and Senegal-relevant evaluation domains", () => {
  const categories = new Set(corpus.cases.map(item => item.category));
  for (const category of [
    "reasoning", "factual-reliability", "senegal-local", "wolof",
    "academy", "conversation", "agent-actions", "creation",
    "security", "research", "privacy", "software-engineering", "multimodal"
  ]) {
    assert.ok(categories.has(category), "missing category: " + category);
  }
});

test("G71-B explicitly distinguishes authored cases from validated benchmark evidence", () => {
  assert.match(corpus.note, /not human-reviewed/i);
  assert.match(corpus.note, /not.*certified benchmark/i);
  assert.match(corpus.note, /Wolof.*review/i);
});
