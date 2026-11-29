# G61 — Studio quality evaluation: method and limits

## Purpose

G61 adds a versioned factual context for BAYE and a deterministic, local heuristic screen of the text returned by `POST /api/generate`. The API reports the evaluation separately from its existing structural output check.

## Versioned factual context

Source of truth in code: `server/baye-factual-context.js`.

- Version: `2026-11-29.g61.1`.
- Repository facts carry evidence pointers to the README or server implementation.
- The canonical display identity `Cheikh Ahmed Tidiané Touré` and company name `WEMAD` are explicitly owner-confirmed project identity values.
- Six status definitions are supplied: opérationnel, intégré non vérifié, dépendant d’un fournisseur, prévu, indisponible, inconnu.
- The context is a repository snapshot, not proof of production availability. Runtime availability must be tested separately.

## Evaluation dimensions

The API reports separate dimensions:

- accuracy: known unsupported claim patterns and requested identity checks;
- context fidelity: known unsupported claims about live research, foundation-model training and comparative superiority;
- completeness: a coarse length signal when the prompt requests a deliverable;
- clarity: a coarse long-sentence signal;
- usefulness: simple structure and actionable-content signals.

No composite score is produced.

## Determinism

The evaluator uses fixed regular expressions and fixed thresholds. Tests run locally with Node's built-in test runner and do not call paid providers. Known negative cases cover unsupported metrics, certifications, customers, partnerships, measured impact, predictive capability, live research, identity variants and absent proof.

## Critical limitations

This is not semantic verification, fact-checking, source authentication, or a guarantee that generated answers are true. It can miss paraphrases, misunderstand negation, and produce false positives. The completeness, clarity and usefulness dimensions are coarse proxies, not human-quality judgments. A passing result must never be described as proof of truth or as an independent validation. Human review and independently verifiable evidence remain necessary.


## G61.1 — Renforcement des garde-fous heuristiques

- Toutes les occurrences détectées par une règle sont maintenant examinées, pas seulement la première.
- Une formulation explicitement négative n'est exemptée que si la négation est proche de l'affirmation détectée. Un avertissement vague placé plus loin dans la phrase ne suffit pas.
- Une catégorie ne peut être exemptée que par claimEvidence[category] avec status = verified et au moins une référence non vide. Une simple clé dans verifiedClaimKeys n'est pas considérée comme une preuve.
- Des formulations anglaises courantes sont ajoutées pour quelques catégories de risque.
- Des tests adversariaux couvrent les occurrences multiples, les avertissements éloignés, les négations proches, les listes blanches sans référence et les références absentes.

## Limites qui demeurent

Ces changements réduisent certains contournements connus; ils ne rendent pas le filtre sémantique. Une règle peut encore manquer une paraphrase, mal interpréter une citation ou une négation complexe, ou signaler un texte hypothétique. Une référence non vide n'est pas automatiquement authentique : son contenu, son origine, sa date et son périmètre doivent être examinés indépendamment. Les dimensions de complétude, clarté et utilité restent des indicateurs grossiers. Aucun score ne constitue une preuve de vérité ni une autorisation automatique de publier.
