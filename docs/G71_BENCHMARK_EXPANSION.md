# G71-B — Offline benchmark expansion

## Scope

This lot expands the G71 starter corpus from 12 to 49 authored cases (37 additions) across 13 categories: reasoning, factual reliability, Senegal-local questions, Wolof, Academy, conversation fidelity, agent actions, creation, security, research, privacy, software engineering, and multimodal evaluation.

Each case contains a prompt and at least two human-review criteria. The fixture is deterministic and can be validated offline.

## What this proves

- The corpus parses as JSON.
- Case IDs are unique.
- Prompts and review criteria meet the structural contract.
- Required evaluation categories are represented.
- The corpus note preserves the distinction between authored cases and validated evidence.

## What this does not prove

- The answers produced by BAYE are correct or high quality.
- The cases have been reviewed by qualified humans.
- Senegal-specific procedures are current or independently confirmed.
- Wolof translations are accurate or native-speaker certified.
- Image/video realism or software generation quality has been measured.
- BAYE is certified, release-ready, or superior to another model.

Senegal-local cases require dated official sources. Wolof cases require qualified native-speaker review. Current facts require source capture and review dates. No automatic semantic score, external provider call, paid generation, live task execution, or production configuration change is included.

## Growth plan toward 200

The current 49 are authored starter cases, not 49 validated cases. The next increments should add cases in reviewed batches, record provenance and reviewer evidence, resolve ambiguous prompts, and avoid marking a case validated until its expected behavior and source basis have been independently checked.
